import { Company } from '../../models/Company.js';
import { Purchase } from '../../models/Purchase.js';
import { SupplierPayment } from '../../models/SupplierPayment.js';
import { ApiError } from '../../utils/ApiError.js';
import { roundMoney } from '../../utils/money.js';
import { buildPaginationMeta, dateRange, escapeRegex, sortSpec, wordPrefixFilter } from '../../utils/query.js';
import { isDuplicateKey, runOnceInTransaction } from '../../services/transaction.js';
import { adjustCompany, newBatchId } from '../../services/ledger.js';
import { audit } from '../../services/audit.js';
import { cached, invalidateCache, TAGS } from '../../services/cache.js';
import { allocateSupplierOldestFirst, writeSupplierPayments } from '../purchases/purchaseSettlement.js';

const LIST_FIELDS = 'name gstin stats lastPurchaseAt createdAt updatedAt';

const SORTS = {
  createdAt: 'createdAt',
  lastPurchaseAt: 'lastPurchaseAt',
  outstanding: 'stats.outstanding',
  totalPurchased: 'stats.totalPurchased',
};

const nameTaken = () => ApiError.conflict('A company with this name already exists', [{ field: 'name', message: 'Name already in use' }]);

function searchFilter(search) {
  if (!search) return {};
  return wordPrefixFilter('nameWords', search) ?? { _id: null };
}

export async function listCompanies({ page, limit, search, sort, order, filter }) {
  const query = { ...searchFilter(search) };
  if (filter === 'due') query['stats.outstanding'] = { $gt: 0 };

  let finder = Company.find(query);
  finder = sort === 'name'
    ? finder.collation({ locale: 'en', strength: 2 }).sort({ name: order === 'asc' ? 1 : -1, _id: 1 })
    : finder.sort(sortSpec(SORTS[sort], order));

  const [rows, total, summary] = await Promise.all([
    finder.skip((page - 1) * limit).limit(limit).select(LIST_FIELDS).lean(),
    Company.countDocuments(query),
    companyTotals(),
  ]);
  const meta = buildPaginationMeta({ page, limit, total });
  meta.summary = summary;
  return { data: rows, meta };
}

/** Totals across every company; cached until the next purchase-side write. */
function companyTotals() {
  return cached('companies:totals', async () => {
    const [row] = await Company.aggregate([
      { $group: { _id: null, count: { $sum: 1 }, purchased: { $sum: '$stats.totalPurchased' }, outstanding: { $sum: '$stats.outstanding' } } },
    ]);
    return { companies: row?.count ?? 0, purchased: roundMoney(row?.purchased ?? 0), outstanding: roundMoney(row?.outstanding ?? 0) };
  }, [TAGS.PURCHASES]);
}

export function companyOptions(search) {
  return Company.find(searchFilter(search))
    .collation({ locale: 'en', strength: 2 })
    .sort({ name: 1 })
    .limit(15)
    .select('name stats.outstanding')
    .lean();
}

export async function getCompany(id) {
  const company = await Company.findById(id).select(LIST_FIELDS + ' notes').lean();
  if (!company) throw ApiError.notFound('Company not found');
  return company;
}

async function assertNameFree(name, exceptId) {
  const filter = { name };
  if (exceptId) filter._id = { $ne: exceptId };
  if (await Company.exists(filter).collation({ locale: 'en', strength: 2 })) throw nameTaken();
}

export async function createCompany(body, ctx) {
  await assertNameFree(body.name);
  try {
    const company = await Company.create(body);
    invalidateCache(TAGS.PURCHASES);
    await audit(ctx, { action: 'company.create', entity: 'Company', entityId: company._id, label: company.name });
    return company.toObject();
  } catch (err) {
    if (isDuplicateKey(err, 'name')) throw nameTaken();
    throw err;
  }
}

/** Purchases keep the supplier name they were saved with; renaming changes the record only. */
export async function updateCompany(id, body, ctx) {
  const company = await Company.findById(id);
  if (!company) throw ApiError.notFound('Company not found');
  await assertNameFree(body.name, id);
  Object.assign(company, Object.fromEntries(Object.entries(body).filter(([, v]) => v !== undefined)));
  try {
    await company.save();
  } catch (err) {
    if (isDuplicateKey(err, 'name')) throw nameTaken();
    throw err;
  }
  // Names also show on the purchase dashboard.
  invalidateCache(TAGS.PURCHASES);
  await audit(ctx, { action: 'company.update', entity: 'Company', entityId: id, label: company.name });
  return company.toObject();
}

export async function deleteCompany(id, ctx) {
  const company = await Company.findById(id).lean();
  if (!company) throw ApiError.notFound('Company not found');
  const [purchases, payments] = await Promise.all([Purchase.exists({ company: id }), SupplierPayment.exists({ company: id })]);
  if (purchases || payments) throw ApiError.conflict('This company has purchases or payments, so it cannot be deleted.');
  // A purchase saved after the checks above bumps purchaseCount in its own transaction, so the delete
  // only goes through while the company is still unused; the checks alone could race.
  const { deletedCount } = await Company.deleteOne({ _id: id, 'stats.purchaseCount': { $not: { $gt: 0 } } });
  if (!deletedCount) {
    if (await Company.exists({ _id: id })) throw ApiError.conflict('This company has purchases or payments, so it cannot be deleted.');
    throw ApiError.notFound('Company not found');
  }
  await audit(ctx, { action: 'company.delete', entity: 'Company', entityId: id, label: company.name });
  invalidateCache(TAGS.PURCHASES);
  return company;
}

/** A supplier's payments, newest first; search matches purchase no., invoice no. or reference (prefix). */
export async function listCompanyPayments(companyId, { page, limit, search, mode, status, from, to }) {
  const filter = { company: companyId };
  if (mode && mode !== 'all') filter.mode = mode;
  if (status === 'active') filter.voidedAt = null;
  if (status === 'void') filter.voidedAt = { $ne: null };
  const date = dateRange(from, to);
  if (date) filter.date = date;
  if (search) {
    const prefix = new RegExp(`^${escapeRegex(search)}`, 'i');
    filter.$or = [{ purchaseNo: prefix }, { invoiceNo: prefix }, { reference: prefix }];
  }
  const [rows, total] = await Promise.all([
    SupplierPayment.find(filter).sort({ date: -1, _id: -1 }).skip((page - 1) * limit).limit(limit).lean(),
    SupplierPayment.countDocuments(filter),
  ]);
  return { data: rows, meta: buildPaginationMeta({ page, limit, total }) };
}

/** Pays a supplier's unpaid purchases, oldest first. Overpaying is refused: supplier advances are not tracked. */
export async function payCompany(companyId, { amount, mode, reference, date = new Date(), note, requestId }, ctx) {
  const isRecorded = (key) => SupplierPayment.exists({ requestId: key }).then(Boolean);
  const duplicate = async () => ({ company: await getCompany(companyId), duplicate: true, purchases: 0 });
  if (requestId && (await isRecorded(requestId))) return duplicate();

  const { duplicate: repeated, result: outcome } = await runOnceInTransaction(requestId, isRecorded, async (session) => {
    const company = await Company.findById(companyId).select('name stats').session(session).lean();
    if (!company) throw ApiError.notFound('Company not found');
    const owed = roundMoney(company.stats?.outstanding ?? 0);
    if (owed <= 0) throw ApiError.badRequest(`Nothing is pending to ${company.name}.`);
    if (amount > owed + 0.004) {
      throw ApiError.badRequest(`Only ₹${owed} is pending to ${company.name}.`, [{ field: 'amount', message: 'More than the amount pending' }]);
    }

    const { allocations, left } = await allocateSupplierOldestFirst(companyId, amount, session);
    if (left > 0.004) throw ApiError.conflict('The pending amount changed while this was being saved. Please reload and try again.');

    const batchId = newBatchId();
    const rows = allocations.map(({ purchase, amount: paid }) => ({
      company: companyId,
      purchase: purchase._id,
      purchaseNo: purchase.purchaseNo,
      invoiceNo: purchase.invoiceNo,
      amount: paid,
      mode,
      reference,
      date,
      note,
      batchId,
    }));
    if (requestId && rows.length) rows[0].requestId = requestId;
    await writeSupplierPayments(rows, ctx, session);
    await adjustCompany(companyId, { totalPaid: amount, outstanding: -amount }, session);
    await audit(ctx, {
      action: 'company.payment',
      entity: 'Company',
      entityId: companyId,
      label: company.name,
      summary: `₹${amount} ${mode} · ${allocations.length} purchase(s)`,
    }, session);
    return { purchases: allocations.length };
  });
  if (repeated) return duplicate();

  invalidateCache(TAGS.PURCHASES);
  return { company: await getCompany(companyId), duplicate: false, ...outcome };
}
