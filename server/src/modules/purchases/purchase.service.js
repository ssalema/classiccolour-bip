import mongoose from 'mongoose';
import { Purchase } from '../../models/Purchase.js';
import { Company } from '../../models/Company.js';
import { Product } from '../../models/Product.js';
import { PriceHistory } from '../../models/PriceHistory.js';
import { SupplierPayment } from '../../models/SupplierPayment.js';
import { DOC_STATUS, PAYMENT_STATUS, PURCHASE_PREFIX } from '../../constants/index.js';
import { logger } from '../../config/logger.js';
import { ApiError } from '../../utils/ApiError.js';
import { paymentStatusOf, roundMoney, roundQty, sumMoney } from '../../utils/money.js';
import { buildPaginationMeta, dateRange, escapeRegex, sortSpec } from '../../utils/query.js';
import { isDuplicateKey, runInTransaction } from '../../services/transaction.js';
import { allocateNumber, numberContext, resyncCounter } from '../../services/numbering.js';
import { applyStockChanges, assertQtyFitsUnit, loadProducts } from '../../services/inventory.js';
import { adjustCompany, newBatchId } from '../../services/ledger.js';
import { audit, createdByFields } from '../../services/audit.js';
import { cached, invalidateCache } from '../../services/cache.js';
import { getSettingsDoc } from '../settings/setting.service.js';
import { settlePurchase, writeSupplierPayments } from './purchaseSettlement.js';

const MAX_NUMBER_ATTEMPTS = 3;
const ACTIVE = { status: DOC_STATUS.ACTIVE };
const LIST_FIELDS = 'purchaseNo invoiceNo date company companyName total paidAmount balanceDue paymentStatus status items.productName createdByName createdAt updatedAt';

/** Normalised supplier invoice number used for the per-supplier uniqueness index. */
const invoiceKeyOf = (invoiceNo) => invoiceNo?.toUpperCase().replace(/[^A-Z0-9]/g, '') || undefined;

const invoiceTaken = (invoiceNo) =>
  ApiError.conflict(`Invoice ${invoiceNo} from this company is already entered`, [{ field: 'invoiceNo', message: 'Invoice already entered' }]);

const purchaseNumbering = async () => {
  const settings = await getSettingsDoc();
  return { prefix: PURCHASE_PREFIX, digits: settings.billing?.sequenceDigits ?? 4, fyStartMonth: settings.billing?.fyStartMonth ?? 4 };
};

// ---------------------------------------------------------------- items

function buildItems(rows, products, keepIds = new Set()) {
  return rows.map((row, i) => {
    const product = products.get(String(row.product));
    assertQtyFitsUnit(row.qty, product.unit, `Row ${i + 1} (${product.name})`);
    return {
      _id: row._id && keepIds.has(String(row._id)) ? new mongoose.Types.ObjectId(row._id) : new mongoose.Types.ObjectId(),
      product: product._id,
      productName: product.name,
      unit: product.unit,
      qty: roundQty(row.qty),
      rate: roundMoney(row.rate),
      amount: roundMoney(row.qty * row.rate),
    };
  });
}

const stockIn = (items, sign) => items.map((i) => ({ product: i.product, qty: roundQty(sign * i.qty), unitCost: sign > 0 ? i.rate : null }));

/**
 * Sets each product's purchase price to the rate on its latest active purchase (by date, then save
 * time). Selling price is never touched. Price changes are logged with where they came from.
 */
async function refreshPurchasePrices(productIds, { source, ref, ctx }, session) {
  for (const id of new Set(productIds.map(String))) {
    const [latest] = await Purchase.aggregate([
      { $match: { ...ACTIVE, 'items.product': new mongoose.Types.ObjectId(id) } },
      { $sort: { date: -1, createdAt: -1, _id: -1 } },
      { $limit: 1 },
      { $project: { date: 1, items: { $filter: { input: '$items', cond: { $eq: ['$$this.product', new mongoose.Types.ObjectId(id)] } } } } },
    ]).session(session);

    const product = await Product.findById(id).select('purchasePrice lastPurchaseAt').session(session).lean();
    if (!product) continue;
    const rate = latest ? latest.items.at(-1).rate : product.purchasePrice;
    const lastPurchaseAt = latest ? latest.date : null;
    if (rate === product.purchasePrice && String(lastPurchaseAt) === String(product.lastPurchaseAt)) continue;

    await Product.updateOne({ _id: id }, { $set: { purchasePrice: rate, lastPurchaseAt } }, { session });
    if (rate !== product.purchasePrice) {
      await PriceHistory.create(
        [{ product: id, field: 'purchasePrice', from: product.purchasePrice, to: rate, source, ref, by: ctx.user?.id, byName: ctx.user?.name ?? '' }],
        { session },
      );
    }
  }
}

// ---------------------------------------------------------------- reads

function buildFilter({ search, from, to, company, product, status }) {
  const filter = {};
  if (status === 'cancelled') filter.status = DOC_STATUS.CANCELLED;
  else {
    filter.status = DOC_STATUS.ACTIVE;
    if (status) filter.paymentStatus = status;
  }
  if (company) filter.company = new mongoose.Types.ObjectId(company);
  if (product) filter['items.product'] = new mongoose.Types.ObjectId(product);
  const date = dateRange(from, to);
  if (date) filter.date = date;
  if (search) {
    const rx = new RegExp(escapeRegex(search), 'i');
    const prefix = new RegExp(`^${escapeRegex(search.toUpperCase())}`);
    const key = invoiceKeyOf(search);
    filter.$or = [{ purchaseNo: prefix }, { companyName: rx }, { 'items.productName': rx }];
    if (key) filter.$or.push({ invoiceKey: new RegExp(`^${escapeRegex(key)}`) });
  }
  return filter;
}

export function summarizePurchases(query) {
  const { search, from, to, company, product, status } = query;
  return cached(`purchases:summary:${JSON.stringify({ search, from, to, company, product, status })}`, async () => {
    const [row] = await Purchase.aggregate([
      { $match: buildFilter(query) },
      {
        $group: {
          _id: null,
          totalAmount: { $sum: '$total' },
          paid: { $sum: '$paidAmount' },
          due: { $sum: '$balanceDue' },
          count: { $sum: 1 },
          unpaidCount: { $sum: { $cond: [{ $ne: ['$paymentStatus', PAYMENT_STATUS.PAID] }, 1, 0] } },
        },
      },
      { $project: { _id: 0 } },
    ]);
    const base = row ?? { totalAmount: 0, paid: 0, due: 0, count: 0, unpaidCount: 0 };
    return { ...base, totalAmount: roundMoney(base.totalAmount), paid: roundMoney(base.paid), due: roundMoney(base.due) };
  });
}

export async function listPurchases(query) {
  const { page, limit, sort, order, summary: withSummary } = query;
  const filter = buildFilter(query);
  const [rows, total, summary] = await Promise.all([
    Purchase.find(filter).sort(sortSpec(sort, order)).skip((page - 1) * limit).limit(limit).select(LIST_FIELDS).lean(),
    Purchase.countDocuments(filter),
    withSummary ? summarizePurchases(query) : null,
  ]);
  const meta = buildPaginationMeta({ page, limit, total });
  if (summary) meta.summary = summary;
  return { data: rows, meta };
}

export async function getPurchase(id) {
  const purchase = await Purchase.findById(id).lean();
  if (!purchase) throw ApiError.notFound('Purchase not found');
  const payments = await SupplierPayment.find({ purchase: id }).sort({ date: -1, _id: -1 }).lean();
  return { ...purchase, payments };
}

// ---------------------------------------------------------------- create

const findByRequestId = async (requestId) => (requestId ? Purchase.findOne({ requestId }).lean() : null);
const savesInFlight = new Map();

/** Same idempotency as bills: one `requestId` → one purchase, even when the request is retried mid-save. */
export function createPurchase(body, ctx) {
  const { requestId } = body;
  if (!requestId) return savePurchaseWithRetry(body, ctx);
  const running = savesInFlight.get(requestId);
  if (running) return running.then(({ purchase }) => ({ purchase, created: false }), () => createPurchase(body, ctx));
  const save = savePurchaseWithRetry(body, ctx).finally(() => savesInFlight.delete(requestId));
  savesInFlight.set(requestId, save);
  return save;
}

async function savePurchaseWithRetry(body, ctx) {
  const existing = await findByRequestId(body.requestId);
  if (existing) return { purchase: existing, created: false };
  const context = numberContext(await purchaseNumbering(), body.date);

  for (let attempt = 1; attempt <= MAX_NUMBER_ATTEMPTS; attempt += 1) {
    try {
      const purchase = await runInTransaction((session) => savePurchase(body, ctx, context, session));
      invalidateCache();
      logger.info('Purchase created', { purchaseNo: purchase.purchaseNo, total: purchase.total });
      return { purchase, created: true };
    } catch (err) {
      if (isDuplicateKey(err, 'requestId')) return { purchase: await findByRequestId(body.requestId), created: false };
      if (isDuplicateKey(err, 'invoiceKey')) throw invoiceTaken(body.invoiceNo);
      if (!isDuplicateKey(err, 'purchaseNo') || attempt === MAX_NUMBER_ATTEMPTS) throw err;
      await resyncCounter(Purchase, 'purchaseNo', context);
    }
  }
  throw ApiError.conflict('Could not allocate a unique purchase number. Please try again.');
}

async function savePurchase(body, ctx, context, session) {
  const { company: companyId, invoiceNo, date, items: rows, notes, payment, requestId } = body;
  const company = await Company.findById(companyId).select('name').session(session).lean();
  if (!company) throw ApiError.badRequest('The selected company no longer exists');

  const products = await loadProducts(rows.map((r) => r.product), session, { activeOnly: true });
  const items = buildItems(rows, products);
  const total = sumMoney(items.map((i) => i.amount));
  if (payment.amount > total + 0.004) {
    throw ApiError.badRequest('Amount paid cannot be more than the purchase total', [{ field: 'payment.amount', message: 'More than the total' }]);
  }
  const paidAmount = roundMoney(payment.amount);
  const balanceDue = roundMoney(total - paidAmount);

  const purchaseNo = await allocateNumber(context, session);
  const [purchase] = await Purchase.create(
    [{
      purchaseNo,
      fy: context.fy.label,
      company: company._id,
      companyName: company.name,
      invoiceNo,
      invoiceKey: invoiceKeyOf(invoiceNo),
      date,
      items,
      total,
      paidAmount,
      balanceDue,
      paymentStatus: paymentStatusOf(total, balanceDue),
      notes,
      ...createdByFields(ctx),
      requestId,
    }],
    { session },
  );

  const ref = { kind: 'Purchase', id: purchase._id, no: purchaseNo };
  await applyStockChanges(stockIn(items, 1), { type: 'purchase', ref, ctx }, session);
  await refreshPurchasePrices(items.map((i) => i.product), { source: 'purchase', ref, ctx }, session);

  await writeSupplierPayments(
    [{ company: company._id, purchase: purchase._id, purchaseNo, invoiceNo, amount: paidAmount, mode: payment.mode, reference: payment.reference, date, note: 'Paid at purchase', batchId: newBatchId() }],
    ctx,
    session,
  );
  await adjustCompany(company._id, { purchaseCount: 1, totalPurchased: total, totalPaid: paidAmount, outstanding: balanceDue }, session, { lastPurchaseAt: date });
  await audit(ctx, {
    action: 'purchase.create',
    entity: 'Purchase',
    entityId: purchase._id,
    label: purchaseNo,
    summary: `${company.name}${invoiceNo ? ` · inv ${invoiceNo}` : ''} · ₹${total}`,
  }, session);

  const { requestId: _key, ...saved } = purchase.toObject();
  return saved;
}

// ---------------------------------------------------------------- edit

const EDIT_CONFLICT = 'This purchase was changed somewhere else after you opened it. Reload it and make your changes again.';

function diffPurchase(current, next) {
  const changes = [];
  const add = (field, label, from, to) => String(from ?? '') !== String(to ?? '') && changes.push({ field, label, from, to });
  add('invoiceNo', 'Invoice no.', current.invoiceNo, next.invoiceNo);
  if (current.date.getTime() !== next.date.getTime()) changes.push({ field: 'date', label: 'Date', from: current.date, to: next.date });
  const old = new Map(current.items.map((i) => [String(i._id), i]));
  next.items.forEach((item, idx) => {
    const prev = old.get(String(item._id));
    const row = `Item ${idx + 1}`;
    if (!prev) return changes.push({ field: `items.${item._id}`, label: `${row} added`, from: null, to: `${item.productName} × ${item.qty} @ ₹${item.rate}` });
    old.delete(String(item._id));
    if (String(prev.product) !== String(item.product)) add(`items.${item._id}.product`, `${row} product`, prev.productName, item.productName);
    add(`items.${item._id}.qty`, `${row} qty`, prev.qty, item.qty);
    add(`items.${item._id}.rate`, `${row} rate`, prev.rate, item.rate);
    return null;
  });
  for (const prev of old.values()) changes.push({ field: `items.${prev._id}`, label: `${prev.productName} removed`, from: `${prev.qty} @ ₹${prev.rate}`, to: null });
  add('notes', 'Notes', current.notes, next.notes);
  add('total', 'Total amount', current.total, next.total);
  return changes;
}

/**
 * Edits a purchase: stock is re-diffed per product (removing stock that was already sold is refused
 * unless negative stock is allowed) and the total may not drop below what was already paid.
 */
export async function updatePurchase(id, body, ctx) {
  const settings = await getSettingsDoc();
  try {
    const result = await runInTransaction(async (session) => {
      const current = await Purchase.findOne({ _id: id, ...ACTIVE }).session(session).lean();
      if (!current) throw ApiError.notFound('Purchase not found or already cancelled');
      if (body.updatedAt && current.updatedAt?.getTime() !== body.updatedAt.getTime()) throw ApiError.conflict(EDIT_CONFLICT);

      const products = await loadProducts(body.items.map((r) => r.product), session);
      const onPurchase = new Set(current.items.map((i) => String(i.product)));
      for (const p of products.values()) {
        if (!p.isActive && !onPurchase.has(String(p._id))) throw ApiError.badRequest(`"${p.name}" is inactive. Activate it in Products first.`);
      }
      const items = buildItems(body.items, products, new Set(current.items.map((i) => String(i._id))));
      const total = sumMoney(items.map((i) => i.amount));
      if (total < current.paidAmount - 0.004) {
        throw ApiError.badRequest(`The total cannot be less than ₹${current.paidAmount} already paid. Void a payment first.`);
      }
      const next = { invoiceNo: body.invoiceNo, date: body.date, items, notes: body.notes, total };
      const changes = diffPurchase(current, next);
      if (!changes.length) return { purchase: current, changed: false };

      const balanceDue = roundMoney(total - current.paidAmount);
      const at = new Date();
      const updated = await Purchase.findOneAndUpdate(
        { _id: id, ...ACTIVE, updatedAt: current.updatedAt, paidAmount: current.paidAmount },
        {
          $set: { ...next, invoiceKey: invoiceKeyOf(body.invoiceNo), balanceDue, paymentStatus: paymentStatusOf(total, balanceDue), updatedAt: at },
          $push: { history: { at, by: ctx.user.id, byName: ctx.user.name, action: 'edit', changes } },
        },
        { returnDocument: 'after', runValidators: true, timestamps: false, session },
      ).lean();
      if (!updated) throw ApiError.conflict(EDIT_CONFLICT);

      const ref = { kind: 'Purchase', id: current._id, no: current.purchaseNo };
      await applyStockChanges([...stockIn(current.items, -1), ...stockIn(items, 1)], {
        type: 'purchase_edit',
        ref,
        ctx,
        allowNegative: settings.inventory?.allowNegativeStock,
      }, session);
      await refreshPurchasePrices([...current.items, ...items].map((i) => i.product), { source: 'purchase_edit', ref, ctx }, session);
      await adjustCompany(current.company, { totalPurchased: roundMoney(total - current.total), outstanding: roundMoney(balanceDue - current.balanceDue) }, session, { lastPurchaseAt: body.date });
      await audit(ctx, {
        action: 'purchase.update',
        entity: 'Purchase',
        entityId: current._id,
        label: current.purchaseNo,
        summary: `${changes.length} change${changes.length === 1 ? '' : 's'}`,
        meta: { fields: changes.map((c) => c.label), fromTotal: current.total, toTotal: total },
      }, session);
      return { purchase: updated, changed: true };
    });
    if (result.changed) invalidateCache();
    return result;
  } catch (err) {
    if (isDuplicateKey(err, 'invoiceKey')) throw invoiceTaken(body.invoiceNo);
    throw err;
  }
}

// ---------------------------------------------------------------- cancel

/** Cancels a purchase: its stock is taken back out. Blocked while payments on it are active. */
export async function cancelPurchase(id, { reason }, ctx) {
  const settings = await getSettingsDoc();
  const purchase = await runInTransaction(async (session) => {
    const current = await Purchase.findOne({ _id: id, ...ACTIVE }).session(session).lean();
    if (!current) throw ApiError.notFound('Purchase not found or already cancelled');
    if (current.paidAmount > 0) {
      throw ApiError.conflict(`₹${current.paidAmount} has been paid on this purchase. Void those payments first, then cancel it.`);
    }
    const at = new Date();
    const updated = await Purchase.findOneAndUpdate(
      { _id: id, ...ACTIVE, paidAmount: 0 },
      {
        $set: { status: DOC_STATUS.CANCELLED, cancelledAt: at, cancelledByName: ctx.user.name, cancelReason: reason, balanceDue: 0, updatedAt: at },
        $unset: { invoiceKey: 1 },
        $push: { history: { at, by: ctx.user.id, byName: ctx.user.name, action: 'cancel', note: reason, changes: [] } },
      },
      { returnDocument: 'after', timestamps: false, session },
    ).lean();
    if (!updated) throw ApiError.conflict(EDIT_CONFLICT);

    const ref = { kind: 'Purchase', id: current._id, no: current.purchaseNo };
    await applyStockChanges(stockIn(current.items, -1), {
      type: 'purchase_cancel',
      ref,
      note: reason,
      ctx,
      allowNegative: settings.inventory?.allowNegativeStock,
    }, session);
    await refreshPurchasePrices(current.items.map((i) => i.product), { source: 'purchase_cancel', ref, ctx }, session);
    await adjustCompany(current.company, { purchaseCount: -1, totalPurchased: -current.total, outstanding: -current.balanceDue }, session);
    await audit(ctx, { action: 'purchase.cancel', entity: 'Purchase', entityId: current._id, label: current.purchaseNo, summary: reason }, session);
    return updated;
  });
  invalidateCache();
  return purchase;
}

// ---------------------------------------------------------------- payments

export async function addPurchasePayment(id, { amount, mode, reference, date = new Date(), note, requestId }, ctx) {
  if (requestId && (await SupplierPayment.exists({ requestId }))) return { purchase: await getPurchase(id), duplicate: true };
  await runInTransaction(async (session) => {
    const current = await Purchase.findOne({ _id: id, ...ACTIVE }).session(session).lean();
    if (!current) throw ApiError.notFound('Purchase not found or cancelled');
    if (current.balanceDue <= 0) throw ApiError.badRequest('This purchase is already fully paid.');
    if (amount > current.balanceDue + 0.004) {
      throw ApiError.badRequest(`Only ₹${current.balanceDue} is due on this purchase.`, [{ field: 'amount', message: 'More than the amount due' }]);
    }
    await settlePurchase(current, amount, session);
    await writeSupplierPayments(
      [{ company: current.company, purchase: current._id, purchaseNo: current.purchaseNo, invoiceNo: current.invoiceNo, amount, mode, reference, date, note, batchId: newBatchId(), requestId }],
      ctx,
      session,
    );
    await adjustCompany(current.company, { totalPaid: amount, outstanding: -amount }, session);
    await audit(ctx, { action: 'purchase.payment', entity: 'Purchase', entityId: current._id, label: current.purchaseNo, summary: `₹${amount} ${mode}` }, session);
  });
  invalidateCache();
  return { purchase: await getPurchase(id), duplicate: false };
}

/** Voids a supplier payment (entered by mistake). The row stays, marked void, for the record. */
export async function voidPurchasePayment(id, paymentId, { reason }, ctx) {
  await runInTransaction(async (session) => {
    const payment = await SupplierPayment.findOne({ _id: paymentId, purchase: id }).session(session).lean();
    if (!payment) throw ApiError.notFound('Payment not found');
    if (payment.voidedAt) throw ApiError.badRequest('This payment is already void');
    const current = await Purchase.findOne({ _id: id, ...ACTIVE }).session(session).lean();
    if (!current) throw ApiError.badRequest('Payments on a cancelled purchase cannot be changed');

    const voided = await SupplierPayment.updateOne(
      { _id: paymentId, voidedAt: null },
      { $set: { voidedAt: new Date(), voidedByName: ctx.user.name, note: payment.note ? `${payment.note} · Void: ${reason}` : `Void: ${reason}` } },
      { session },
    );
    if (!voided.modifiedCount) throw ApiError.conflict('This payment was changed at the same moment. Reload and try again.');
    await settlePurchase(current, -payment.amount, session);
    await adjustCompany(current.company, { totalPaid: -payment.amount, outstanding: payment.amount }, session);
    await audit(ctx, { action: 'purchase.payment_void', entity: 'Purchase', entityId: current._id, label: current.purchaseNo, summary: `₹${payment.amount} voided · ${reason}` }, session);
  });
  invalidateCache();
  return getPurchase(id);
}
