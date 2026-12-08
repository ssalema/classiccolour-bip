import { Customer } from '../../models/Customer.js';
import { Bill } from '../../models/Bill.js';
import { Payment } from '../../models/Payment.js';
import { LEDGER_MODE, PAYMENT_KIND } from '../../constants/index.js';
import { ApiError } from '../../utils/ApiError.js';
import { roundMoney } from '../../utils/money.js';
import { buildPaginationMeta, escapeRegex, searchWords, sortSpec, wordPrefixFilter } from '../../utils/query.js';
import { runInTransaction, runOnceInTransaction, isDuplicateKey } from '../../services/transaction.js';
import { adjustCustomer, newBatchId, writePayments } from '../../services/ledger.js';
import { audit } from '../../services/audit.js';
import { cached, invalidateCache, TAGS } from '../../services/cache.js';
import { advanceAppliedRows, allocatePending, billPaymentRows, openingRow } from '../bills/billSettlement.js';

const LIST_FIELDS = 'name phone address gstin advanceBalance openingBalance openingDue stats lastBillAt createdAt updatedAt';

const SORTS = {
  name: 'name',
  createdAt: 'createdAt',
  lastBillAt: 'lastBillAt',
  outstanding: 'stats.outstanding',
  advance: 'advanceBalance',
  totalBilled: 'stats.totalBilled',
};

const phoneTaken = () =>
  ApiError.conflict('A customer with this contact number already exists', [{ field: 'phone', message: 'Contact number already in use' }]);

function searchFilter(search) {
  if (!search) return {};
  return wordPrefixFilter('nameWords', search) ?? { _id: null };
}

/** Totals across every customer; cached until the next sales write. */
const customerTotals = () =>
  cached('customers:totals', async () => {
    const [row] = await Customer.aggregate([
      { $group: { _id: null, outstanding: { $sum: '$stats.outstanding' }, advance: { $sum: '$advanceBalance' }, count: { $sum: 1 } } },
    ]);
    return { customers: row?.count ?? 0, outstanding: roundMoney(row?.outstanding ?? 0), advance: roundMoney(row?.advance ?? 0) };
  }, [TAGS.SALES]);

export async function listCustomers({ page, limit, search, sort, order, filter }) {
  const query = { ...searchFilter(search) };
  if (filter === 'due') query['stats.outstanding'] = { $gt: 0 };
  if (filter === 'advance') query.advanceBalance = { $gt: 0 };

  let finder = Customer.find(query);
  // Name sort walks the { name, _id } collation index, so both keys go the same direction.
  finder = sort === 'name'
    ? finder.collation({ locale: 'en', strength: 2 }).sort(sortSpec('name', order))
    : finder.sort(sortSpec(SORTS[sort], order));
  const [rows, total, summary] = await Promise.all([
    finder.skip((page - 1) * limit).limit(limit).select(LIST_FIELDS).lean(),
    Customer.countDocuments(query),
    customerTotals(),
  ]);
  const meta = buildPaginationMeta({ page, limit, total });
  meta.summary = summary;
  return { data: rows, meta };
}

export function customerOptions(search) {
  return Customer.find(searchFilter(search))
    .sort({ lastBillAt: -1, _id: -1 })
    .limit(10)
    .select('name phone address advanceBalance stats.outstanding')
    .lean();
}

/** Returning-customer lookup at the counter. Null when the number is new. */
export function findByPhone(phone) {
  return Customer.findOne({ phone }).select(LIST_FIELDS).lean();
}

export async function getCustomer(id) {
  const customer = await Customer.findById(id).select(LIST_FIELDS + ' notes').lean();
  if (!customer) throw ApiError.notFound('Customer not found');
  return customer;
}

/** `openingBalance`: dues from before the app. It counts as pending and is settled before any bill. */
export async function createCustomer({ openingBalance = 0, ...body }, ctx) {
  if (await Customer.exists({ phone: body.phone })) throw phoneTaken();
  try {
    const customer = await Customer.create({
      ...body,
      openingBalance,
      openingDue: openingBalance,
      stats: { outstanding: openingBalance },
    });
    invalidateCache(TAGS.SALES);
    await audit(ctx, {
      action: 'customer.create',
      entity: 'Customer',
      entityId: customer._id,
      label: customer.name,
      summary: openingBalance > 0 ? `Opening balance ₹${openingBalance}` : '',
    });
    return customer.toObject();
  } catch (err) {
    if (isDuplicateKey(err, 'phone')) throw phoneTaken();
    throw err;
  }
}

/** Bills keep the name they were printed with; only the customer record changes. */
export async function updateCustomer(id, body, ctx) {
  const customer = await Customer.findById(id);
  if (!customer) throw ApiError.notFound('Customer not found');
  if (body.phone !== customer.phone && (await Customer.exists({ phone: body.phone, _id: { $ne: id } }))) throw phoneTaken();
  Object.assign(customer, Object.fromEntries(Object.entries(body).filter(([, v]) => v !== undefined)));
  try {
    await customer.save();
  } catch (err) {
    if (isDuplicateKey(err, 'phone')) throw phoneTaken();
    throw err;
  }
  // Names and phones also show on the dashboard's top-due list.
  invalidateCache(TAGS.SALES);
  await audit(ctx, { action: 'customer.update', entity: 'Customer', entityId: customer._id, label: customer.name });
  return customer.toObject();
}

/** Only a customer with no bills and no payments can be deleted; history is never orphaned. */
export async function deleteCustomer(id, ctx) {
  const customer = await Customer.findById(id).lean();
  if (!customer) throw ApiError.notFound('Customer not found');
  const [bills, payments] = await Promise.all([Bill.exists({ customer: id }), Payment.exists({ customer: id })]);
  if (bills || payments) throw ApiError.conflict('This customer has bills or payments, so it cannot be deleted.');
  // A bill or payment saved after the checks above bumps these counters in its own transaction, so
  // the delete only goes through while the customer is still untouched; the checks alone could race.
  const { deletedCount } = await Customer.deleteOne({
    _id: id,
    'stats.billCount': { $not: { $gt: 0 } },
    advanceBalance: { $not: { $gt: 0 } },
    'stats.totalPaid': { $not: { $gt: 0 } },
  });
  if (!deletedCount) {
    if (await Customer.exists({ _id: id })) throw ApiError.conflict('This customer has bills or payments, so it cannot be deleted.');
    throw ApiError.notFound('Customer not found');
  }
  await audit(ctx, { action: 'customer.delete', entity: 'Customer', entityId: customer._id, label: customer.name });
  invalidateCache(TAGS.SALES);
  return customer;
}

/** A customer's payment rows. `search` matches a bill number prefix or a word in the note. */
export async function listLedger(customerId, { page, limit, search, kind = 'all', mode = 'all' }) {
  const filter = { customer: customerId };
  if (kind !== 'all') filter.kind = kind;
  if (mode !== 'all') filter.mode = mode;
  if (search) {
    const text = escapeRegex(search);
    // Case-insensitive prefix: bill numbers are upper case, but the "Opening balance" label is not.
    // The customer filter already narrows the scan, so the "i" flag costs nothing here.
    filter.$or = [{ billNo: new RegExp(`^${text}`, 'i') }, { billNo: new RegExp(`/0*${text}$`) }, { note: new RegExp(text, 'i') }];
  }
  const [rows, total] = await Promise.all([
    Payment.find(filter).sort({ date: -1, _id: -1 }).skip((page - 1) * limit).limit(limit).lean(),
    Payment.countDocuments(filter),
  ]);
  // Ledger rows outlive a bill deleted for good from the recycle bin: flag them so the panel
  // shows the bill number as text instead of a link to a page that no longer exists.
  const billIds = [...new Set(rows.filter((r) => r.bill).map((r) => String(r.bill)))];
  const existing = billIds.length
    ? new Set((await Bill.find({ _id: { $in: billIds } }).select('_id').lean()).map((b) => String(b._id)))
    : new Set();
  const data = rows.map((r) => (r.bill && !existing.has(String(r.bill)) ? { ...r, billPurged: true } : r));
  return { data, meta: buildPaginationMeta({ page, limit, total }) };
}

const alreadyRecorded = async (requestId) => Boolean(requestId && (await Payment.exists({ requestId })));

/** Money from a customer. With `applyToBills`, unpaid bills are settled oldest first; the rest becomes advance. */
export async function receivePayment(customerId, { amount, mode, date = new Date(), note, applyToBills, requestId }, ctx) {
  const duplicate = async () => ({ customer: await getCustomer(customerId), duplicate: true, opening: 0, allocated: 0, toAdvance: 0 });
  if (await alreadyRecorded(requestId)) return duplicate();

  const { duplicate: repeated, result: outcome } = await runOnceInTransaction(requestId, alreadyRecorded, async (session) => {
    const customer = await Customer.findById(customerId).select('name').session(session).lean();
    if (!customer) throw ApiError.notFound('Customer not found');

    const { opening, allocations, left } = applyToBills
      ? await allocatePending(customerId, amount, 'cash', session)
      : { opening: 0, allocations: [], left: amount };
    const allocated = roundMoney(amount - left - opening);
    const batchId = newBatchId();
    const common = { mode, source: 'customer_payment', date, note, batchId };

    const rows = [
      openingRow(customerId, opening, common),
      ...billPaymentRows(customerId, allocations, common),
      { customer: customerId, kind: PAYMENT_KIND.ADVANCE_DEPOSIT, amount: left, mode, source: 'customer_payment', date, note: note || 'Advance received', batchId },
    ].filter((r) => r.amount >= 0.005);
    if (requestId) rows[0].requestId = requestId;
    await writePayments(rows, ctx, session);

    // "Total paid" stays bill money; the opening balance only leaves pending.
    await adjustCustomer(customerId, { advance: left, openingDue: -opening, totalPaid: allocated, outstanding: -(allocated + opening) }, session);
    await audit(ctx, {
      action: 'customer.payment',
      entity: 'Customer',
      entityId: customerId,
      label: customer.name,
      summary: `₹${amount} ${mode}${opening ? ` · ₹${opening} to opening balance` : ''}${allocated ? ` · ₹${allocated} to ${allocations.length} bill(s)` : ''}${left ? ` · ₹${left} to advance` : ''}`,
    }, session);
    return { opening, allocated, toAdvance: left, bills: allocations.length };
  });
  if (repeated) return duplicate();

  invalidateCache(TAGS.SALES);
  return { customer: await getCustomer(customerId), duplicate: false, ...outcome };
}

/** Uses the customer's advance balance on what they owe: the opening balance first, then unpaid bills oldest first. */
export async function applyAdvance(customerId, ctx) {
  const outcome = await runInTransaction(async (session) => {
    const customer = await Customer.findById(customerId).select('name advanceBalance stats').session(session).lean();
    if (!customer) throw ApiError.notFound('Customer not found');
    const usable = roundMoney(Math.min(customer.advanceBalance, customer.stats?.outstanding ?? 0));
    if (usable <= 0) throw ApiError.badRequest('There is no advance balance or nothing pending to apply it to.');

    const { opening, allocations, left } = await allocatePending(customerId, usable, 'advance', session);
    const applied = roundMoney(usable - left);
    if (applied <= 0) throw ApiError.badRequest('There is nothing pending to apply the advance to.');
    const toBills = roundMoney(applied - opening);
    const batchId = newBatchId();
    const date = new Date();
    await writePayments(
      [
        openingRow(customerId, opening, { mode: LEDGER_MODE.ADVANCE, source: 'apply_advance', date, note: 'Advance applied to opening balance', batchId }),
        ...advanceAppliedRows(customerId, allocations, { source: 'apply_advance', date, note: 'Advance applied to unpaid bill', batchId }),
      ],
      ctx,
      session,
    );
    await adjustCustomer(customerId, { advance: -applied, openingDue: -opening, totalPaid: toBills, outstanding: -applied }, session);
    await audit(ctx, {
      action: 'customer.apply_advance',
      entity: 'Customer',
      entityId: customerId,
      label: customer.name,
      summary: `₹${applied} applied${opening ? ` · ₹${opening} to opening balance` : ''}${toBills ? ` · ₹${toBills} to ${allocations.length} bill(s)` : ''}`,
    }, session);
    return { applied, opening, bills: allocations.length };
  });
  invalidateCache(TAGS.SALES);
  return { customer: await getCustomer(customerId), ...outcome };
}

/** Pays advance back to the customer. Never more than the balance held. */
export async function refundAdvance(customerId, { amount, mode, date = new Date(), note, requestId }, ctx) {
  if (await alreadyRecorded(requestId)) return { customer: await getCustomer(customerId), duplicate: true };
  const { duplicate: repeated } = await runOnceInTransaction(requestId, alreadyRecorded, async (session) => {
    const customer = await Customer.findById(customerId).select('name advanceBalance').session(session).lean();
    if (!customer) throw ApiError.notFound('Customer not found');
    if (amount > customer.advanceBalance + 0.004) {
      throw ApiError.badRequest(`Only ₹${customer.advanceBalance} advance is available to refund.`, [{ field: 'amount', message: 'More than the advance balance' }]);
    }
    await writePayments(
      [{ customer: customerId, kind: PAYMENT_KIND.ADVANCE_REFUND, amount, mode, source: 'refund', date, note: note || 'Advance refunded', batchId: newBatchId(), requestId }],
      ctx,
      session,
    );
    await adjustCustomer(customerId, { advance: -amount }, session);
    await audit(ctx, { action: 'customer.refund', entity: 'Customer', entityId: customerId, label: customer.name, summary: `₹${amount} advance refunded (${mode})` }, session);
  });
  if (repeated) return { customer: await getCustomer(customerId), duplicate: true };
  invalidateCache(TAGS.SALES);
  return { customer: await getCustomer(customerId), duplicate: false };
}

/** Keeps search words in step for customers created by bulk import or older versions. */
export async function backfillCustomerWords() {
  const pending = await Customer.find({ nameWords: null }).select('name phone').lean();
  for (const c of pending) await Customer.updateOne({ _id: c._id }, { $set: { nameWords: searchWords(c.name, c.phone) } });
  return pending.length;
}
