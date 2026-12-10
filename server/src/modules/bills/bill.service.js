import mongoose from 'mongoose';
import { Bill } from '../../models/Bill.js';
import { Customer } from '../../models/Customer.js';
import { Payment } from '../../models/Payment.js';
import { BILL_RETENTION_DAYS, LEDGER_MODE, PAYMENT_KIND, PAYMENT_STATUS } from '../../constants/index.js';
import { ApiError } from '../../utils/ApiError.js';
import { logger } from '../../config/logger.js';
import { lineAmount, paymentStatusOf, roundMoney, roundOffModeOf, roundOffOf, roundQty, sumMoney } from '../../utils/money.js';
import { buildPaginationMeta, dateRange, escapeRegex, searchWords, sortSpec, wordPrefixFilter } from '../../utils/query.js';
import { isDuplicateKey, runInTransaction, runOnceInTransaction } from '../../services/transaction.js';
import { allocateNumber, numberContext, peekNumber, resyncCounter, sequenceOf } from '../../services/numbering.js';
import { applyStockChanges, loadProducts } from '../../services/inventory.js';
import { adjustCustomer, newBatchId, writePayments } from '../../services/ledger.js';
import { audit, auditMany, createdByFields } from '../../services/audit.js';
import { cached, invalidateCache, TAGS } from '../../services/cache.js';
import { billNumbering } from '../settings/setting.service.js';
import { settleBill } from './billSettlement.js';
import { startOfAppDay } from '../../utils/timezone.js';

const MAX_NUMBER_ATTEMPTS = 3;

const LIST_FIELDS =
  'billNo date customer customerName customerPhone total paidAmount advanceApplied balanceDue paymentStatus paymentMode gst.enabled gst.percent createdByName updatedAt createdAt';

// Live bills: a deleted bill has deletedAt set, a bill retained as a completed sale has retainedAt set.
const ACTIVE = { deletedAt: null, retainedAt: null };

// Items & totals

const newItemId = () => new mongoose.Types.ObjectId();

/**
 * Builds stored rows from submitted ones: amounts are computed here (never trusted from the browser), saved rows keep their `_id`.
 */
function buildItems(rows, products, keepIds = new Set()) {
  return rows.map((row) => {
    const product = row.product ? products.get(String(row.product)) : null;
    return {
      _id: row._id && keepIds.has(String(row._id)) ? new mongoose.Types.ObjectId(row._id) : newItemId(),
      product: product ? product._id : null,
      description: row.description,
      shadeNo: row.shadeNo ?? '',
      qty: roundQty(row.qty),
      rate: roundMoney(row.rate),
      discountPercent: roundMoney(row.discountPercent ?? 0),
      amount: lineAmount(row.qty, row.rate, row.discountPercent),
    };
  });
}

/**
 * Subtotal, row discounts, extra discount, then GST (half CGST, half SGST) on the amount after all discounts.
 * GST off stores zero rates, so a later toggle starts clean. Same rule as purchases.
 */
function computeTotals(items, extraDiscount, gst = {}, roundOffMode = 'none') {
  const subtotal = sumMoney(items.map((i) => i.qty * i.rate));
  const net = sumMoney(items.map((i) => i.amount));
  if (extraDiscount > net + 0.004) {
    throw ApiError.badRequest('Extra discount cannot be more than the bill amount', [
      { field: 'extraDiscount', message: 'More than the bill amount' },
    ]);
  }
  const taxable = roundMoney(net - extraDiscount);
  const enabled = Boolean(gst.enabled);
  const percent = enabled ? gst.percent ?? 0 : 0;
  const half = percent / 2;
  const cgst = roundMoney((taxable * half) / 100);
  const sgst = cgst;
  const exact = roundMoney(taxable + cgst + sgst);
  const roundOff = roundOffOf(exact, roundOffMode);
  return {
    subtotal,
    itemDiscount: roundMoney(subtotal - net),
    extraDiscount: roundMoney(extraDiscount),
    gst: { enabled, percent, cgstPercent: half, sgstPercent: half, cgst, sgst },
    roundOff,
    total: roundMoney(exact + roundOff),
  };
}

const gstLabel = (g) => (g?.enabled ? `${g.percent}%` : 'Off');

/** Stock deltas for product rows: `sign` -1 sells, +1 returns. */
const stockChanges = (items, sign) =>
  items.filter((i) => i.product).map((i) => ({ product: i.product, qty: roundQty(sign * i.qty) }));

// Reads

/** Index-backed search: bill number ("CC/26-27/0012"), its sequence ("12"), a customer name word or phone prefix. */
function searchFilter(search) {
  if (!search) return {};
  if (search.includes('/')) return { billNo: new RegExp(`^${escapeRegex(search.toUpperCase())}`) };
  const byWords = wordPrefixFilter('customerWords', search);
  if (/^\d{1,9}$/.test(search)) {
    const byNumber = { seq: Number(search) };
    return byWords ? { $or: [byWords, byNumber] } : byNumber;
  }
  return byWords ?? { _id: null };
}

function buildFilter({ search, from, to, customer, status }) {
  const filter = { ...ACTIVE };
  if (status) filter.paymentStatus = status;
  if (customer) filter.customer = new mongoose.Types.ObjectId(customer);
  const date = dateRange(from, to);
  if (date) filter.date = date;
  return { ...filter, ...searchFilter(search) };
}

/** Totals for the whole filtered set; cached until the next write. */
export function summarizeBills(query) {
  const { search, from, to, customer, status } = query;
  return cached(`bills:summary:${JSON.stringify({ search, from, to, customer, status })}`, async () => {
    const [row] = await Bill.aggregate([
      { $match: buildFilter(query) },
      {
        $group: {
          _id: null,
          totalAmount: { $sum: '$total' },
          collected: { $sum: { $add: ['$paidAmount', '$advanceApplied'] } },
          cashPaid: { $sum: '$paidAmount' },
          advanceUsed: { $sum: '$advanceApplied' },
          due: { $sum: '$balanceDue' },
          count: { $sum: 1 },
          paidCount: { $sum: { $cond: [{ $eq: ['$paymentStatus', PAYMENT_STATUS.PAID] }, 1, 0] } },
          partialCount: { $sum: { $cond: [{ $eq: ['$paymentStatus', PAYMENT_STATUS.PARTIAL] }, 1, 0] } },
          unpaidCount: { $sum: { $cond: [{ $eq: ['$paymentStatus', PAYMENT_STATUS.UNPAID] }, 1, 0] } },
          averageAmount: { $avg: '$total' },
          customers: { $addToSet: '$customer' },
        },
      },
      { $addFields: { customerCount: { $size: '$customers' } } },
      { $project: { _id: 0, customers: 0 } },
    ]);
    const base = row ?? { totalAmount: 0, collected: 0, cashPaid: 0, advanceUsed: 0, due: 0, count: 0, paidCount: 0, partialCount: 0, unpaidCount: 0, averageAmount: 0, customerCount: 0 };
    return {
      ...base,
      totalAmount: roundMoney(base.totalAmount),
      collected: roundMoney(base.collected),
      cashPaid: roundMoney(base.cashPaid),
      advanceUsed: roundMoney(base.advanceUsed),
      due: roundMoney(base.due),
      averageAmount: roundMoney(base.averageAmount ?? 0),
    };
  }, [TAGS.SALES]);
}

export async function listBills(query) {
  const { page, limit, sort, order, summary: withSummary } = query;
  const filter = buildFilter(query);
  const spec = sort === 'billNo' ? { billNo: order === 'asc' ? 1 : -1 } : sortSpec(sort, order);
  const [rows, total, summary] = await Promise.all([
    Bill.find(filter).sort(spec).skip((page - 1) * limit).limit(limit).select(LIST_FIELDS).lean(),
    withSummary ? null : Bill.countDocuments(filter),
    withSummary ? summarizeBills(query) : null,
  ]);
  const meta = buildPaginationMeta({ page, limit, total: withSummary ? summary.count : total });
  if (withSummary) meta.summary = summary;
  return { data: rows, meta };
}

export async function getBill(id) {
  const bill = await Bill.findById(id).lean();
  if (!bill) throw ApiError.notFound('Bill not found');
  const [payments, customer] = await Promise.all([
    Payment.find({ bill: bill._id }).sort({ date: -1, _id: -1 }).lean(),
    Customer.findById(bill.customer).select('name phone address gstin advanceBalance openingDue stats').lean(),
  ]);
  return { ...bill, ...binState(bill), payments, customerAccount: customer };
}

export async function nextBillNumber(date = new Date()) {
  return peekNumber(numberContext(await billNumbering(), date));
}

/** Recent delivery people (name + latest phone), for the bill form's suggestions. */
export async function deliveryPersons(search) {
  // Live bills only, so the newest-first walk can use the { deletedAt, date } index and stop early.
  const match = { deletedAt: null, 'deliveryPerson.name': { $nin: ['', null] } };
  if (search) match['deliveryPerson.name'] = { $regex: `^${escapeRegex(search)}`, $options: 'i' };
  return Bill.aggregate([
    { $match: match },
    { $sort: { date: -1 } },
    { $limit: 500 },
    { $group: { _id: { $toLower: '$deliveryPerson.name' }, name: { $first: '$deliveryPerson.name' }, phone: { $first: '$deliveryPerson.phone' }, last: { $first: '$date' } } },
    { $sort: { last: -1 } },
    { $limit: 10 },
    { $project: { _id: 0, name: 1, phone: 1 } },
  ]);
}

// Create

const findByRequestId = async (requestId) => (requestId ? Bill.findOne({ requestId }).lean() : null);

/** Saves still running, by `requestId`, so a retry that arrives mid-save waits instead of billing twice. */
const savesInFlight = new Map();

export function createBill(body, ctx) {
  const { requestId } = body;
  if (!requestId) return saveBillWithRetry(body, ctx);
  const running = savesInFlight.get(requestId);
  if (running) return running.then(({ bill }) => ({ bill, created: false }), () => createBill(body, ctx));
  const save = saveBillWithRetry(body, ctx).finally(() => savesInFlight.delete(requestId));
  savesInFlight.set(requestId, save);
  return save;
}

async function saveBillWithRetry(body, ctx) {
  const existing = await findByRequestId(body.requestId);
  if (existing) return { bill: existing, created: false };

  const numbering = await billNumbering();
  const context = numberContext(numbering, body.date);

  for (let attempt = 1; attempt <= MAX_NUMBER_ATTEMPTS; attempt += 1) {
    try {
      const bill = await runInTransaction((session) => saveBill(body, ctx, { context }, session));
      invalidateCache(TAGS.SALES, TAGS.STOCK);
      logger.info('Bill created', { billNo: bill.billNo, total: bill.total });
      return { bill, created: true };
    } catch (err) {
      if (isDuplicateKey(err, 'requestId')) return { bill: await findByRequestId(body.requestId), created: false };
      if (!isDuplicateKey(err, 'billNo') || attempt === MAX_NUMBER_ATTEMPTS) throw err;
      logger.warn('Bill number collision, resyncing counter', { attempt });
      await resyncCounter(Bill, 'billNo', context);
    }
  }
  throw ApiError.conflict('Could not allocate a unique bill number. Please try again.');
}

async function upsertCustomer({ phone, name, address }, session) {
  const set = { name, nameWords: searchWords(name, phone) };
  if (address) set.address = address;
  return Customer.findOneAndUpdate(
    { phone },
    { $set: set, $setOnInsert: { phone } },
    { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true, session, runValidators: true },
  ).lean();
}

async function saveBill(body, ctx, { context }, session) {
  const { date, customer: customerInput, siteAddress, deliveryPerson, items: rows, extraDiscount, gst, notes, payment, requestId } = body;

  const customer = await upsertCustomer(customerInput, session);
  const products = await loadProducts(rows.map((r) => r.product), session, { activeOnly: true });
  const items = buildItems(rows, products);
  const totals = computeTotals(items, extraDiscount, gst, body.roundOff);
  if (totals.gst.enabled && !customer.gstin) throw needsGstin();

  // Advance first (if asked), then the cash received; anything over the due becomes new advance.
  const advanceApplied = payment.useAdvance ? roundMoney(Math.min(customer.advanceBalance ?? 0, totals.total)) : 0;
  const dueAfterAdvance = roundMoney(totals.total - advanceApplied);
  const cashApplied = roundMoney(Math.min(payment.amount, dueAfterAdvance));
  const excess = roundMoney(payment.amount - cashApplied);
  const balanceDue = roundMoney(dueAfterAdvance - cashApplied);

  const billNo = await allocateNumber(context, session);
  const [bill] = await Bill.create(
    [
      {
        billNo,
        seq: sequenceOf(billNo),
        fy: context.fy.label,
        date,
        customer: customer._id,
        customerName: customerInput.name,
        customerPhone: customer.phone,
        customerAddress: customerInput.address || customer.address || '',
        customerGstin: customer.gstin || '',
        customerWords: searchWords(customerInput.name, customer.phone),
        siteAddress: siteAddress ?? '',
        deliveryPerson,
        items,
        ...totals,
        paidAmount: cashApplied,
        advanceApplied,
        balanceDue,
        paymentStatus: paymentStatusOf(totals.total, balanceDue),
        paymentMode: payment.amount > 0 ? payment.mode : '',
        notes,
        ...createdByFields(ctx),
        requestId,
      },
    ],
    { session },
  );

  await applyStockChanges(stockChanges(items, -1), {
    type: 'sale',
    ref: { kind: 'Bill', id: bill._id, no: billNo },
    ctx,
  }, session);

  const batchId = newBatchId();
  const common = { customer: customer._id, bill: bill._id, billNo, date, batchId, source: 'billing' };
  await writePayments(
    [
      { ...common, kind: PAYMENT_KIND.ADVANCE_APPLIED, amount: advanceApplied, mode: LEDGER_MODE.ADVANCE, note: 'Advance used at billing' },
      { ...common, kind: PAYMENT_KIND.BILL_PAYMENT, amount: cashApplied, mode: payment.mode, note: 'Payment at billing' },
      { ...common, kind: PAYMENT_KIND.ADVANCE_DEPOSIT, amount: excess, mode: payment.mode, note: `Extra paid on bill ${billNo}` },
    ],
    ctx,
    session,
  );

  await adjustCustomer(
    customer._id,
    {
      advance: roundMoney(excess - advanceApplied),
      billCount: 1,
      totalBilled: totals.total,
      totalPaid: roundMoney(cashApplied + advanceApplied),
      outstanding: balanceDue,
    },
    session,
    { lastBillAt: date },
  );

  await audit(ctx, {
    action: 'bill.create',
    entity: 'Bill',
    entityId: bill._id,
    label: billNo,
    summary: `${customerInput.name} · ₹${totals.total} · ${bill.paymentStatus}`,
    meta: { total: totals.total, paid: cashApplied, advanceApplied, advanceAdded: excess, balanceDue },
  }, session);

  const { requestId: _key, customerWords: _w, ...saved } = bill.toObject();
  return saved;
}

// Edit

/** A GST bill carries the customer's GSTIN. `field: 'gstin'` tells the editor to open the customer form. */
const NEEDS_GSTIN = "Add the customer's GSTIN to save a GST bill.";
const needsGstin = () => ApiError.badRequest(NEEDS_GSTIN, [{ field: 'gstin', message: NEEDS_GSTIN }]);

const EDIT_CONFLICT =
  'This bill was changed somewhere else after you opened it. Reload it to see the latest version, then make your changes again.';

const ITEM_FIELDS = [
  ['description', 'description'],
  ['shadeNo', 'shade no.'],
  ['qty', 'qty'],
  ['rate', 'rate'],
  ['discountPercent', 'discount %'],
];
const itemSnapshot = ({ description, shadeNo, qty, rate, discountPercent, amount }) => ({ description, shadeNo, qty, rate, discountPercent, amount });

function diffItems(before, after) {
  const changes = [];
  const old = new Map(before.map((item) => [String(item._id), item]));
  after.forEach((item, i) => {
    const prev = old.get(String(item._id));
    const row = `Item ${i + 1}`;
    if (!prev) {
      changes.push({ field: `items.${item._id}`, label: `${row} added`, from: null, to: itemSnapshot(item) });
      return;
    }
    old.delete(String(item._id));
    if (String(prev.product ?? '') !== String(item.product ?? '')) {
      changes.push({ field: `items.${item._id}.product`, label: `${row} product`, from: prev.description, to: item.description });
    }
    for (const [key, name] of ITEM_FIELDS) {
      // Rows saved before a field existed read it as empty, not as a change.
      const from = prev[key] ?? (key === 'shadeNo' ? '' : undefined);
      if (from !== item[key]) changes.push({ field: `items.${item._id}.${key}`, label: `${row} ${name}`, from, to: item[key] });
    }
  });
  before.forEach((item, i) => {
    if (old.has(String(item._id))) {
      changes.push({ field: `items.${item._id}`, label: `Item ${i + 1} removed`, from: itemSnapshot(item), to: null });
    }
  });
  return changes;
}

function diffBill(current, next) {
  const changes = [];
  const add = (field, label, from, to) => from !== to && changes.push({ field, label, from, to });
  add('customerName', 'Customer name', current.customerName, next.customerName);
  add('customerAddress', 'Customer address', current.customerAddress ?? '', next.customerAddress);
  add('siteAddress', 'Site address', current.siteAddress ?? '', next.siteAddress);
  add('deliveryPerson.name', 'Delivery person', current.deliveryPerson?.name ?? '', next.deliveryPerson.name);
  add('deliveryPerson.phone', 'Delivery contact', current.deliveryPerson?.phone ?? '', next.deliveryPerson.phone);
  changes.push(...diffItems(current.items, next.items));
  add('extraDiscount', 'Extra discount', current.extraDiscount ?? 0, next.extraDiscount);
  add('gst', 'GST', gstLabel(current.gst), gstLabel(next.gst));
  add('roundOff', 'Round off', current.roundOff ?? 0, next.roundOff ?? 0);
  add('notes', 'Notes', current.notes ?? '', next.notes);
  add('total', 'Total amount', current.total, next.total);
  return changes;
}

/**
 * Edits a bill: re-diffs stock and money. If the new total is below what was settled, the extra goes back to advance.
 * Refused if the bill changed since `updatedAt`; saving identical values is a no-op.
 */
export async function updateBill(id, body, ctx) {
  const result = await runInTransaction(async (session) => {
    const current = await Bill.findOne({ _id: id, ...ACTIVE }).session(session).lean();
    if (!current) throw ApiError.notFound('Bill not found or deleted');
    // Retry of a save that already went through (response lost): report it, don't refuse it.
    if (body.requestId && current.history?.some((h) => h.requestId === body.requestId)) return { bill: current, changed: false, replayed: true };
    if (body.requestId && (await Payment.exists({ requestId: body.requestId }).session(session))) return { bill: current, changed: false, replayed: true };
    if (body.updatedAt && current.updatedAt?.getTime() !== body.updatedAt.getTime()) throw ApiError.conflict(EDIT_CONFLICT);

    const products = await loadProducts(body.items.map((r) => r.product), session);
    // Products already on the bill may be inactive now; only newly added products must be active.
    const existingProducts = new Set(current.items.filter((i) => i.product).map((i) => String(i.product)));
    for (const row of body.items) {
      const p = row.product && products.get(String(row.product));
      if (p && !p.isActive && !existingProducts.has(String(p._id))) throw ApiError.badRequest(`"${p.name}" is inactive. Activate it in Products first.`);
    }

    const items = buildItems(body.items, products, new Set(current.items.map((i) => String(i._id))));
    // Left out: the bill keeps rounding the way it was saved.
    const totals = computeTotals(items, body.extraDiscount, body.gst ?? current.gst, body.roundOff ?? roundOffModeOf(current.roundOff));
    // A bill saved before the customer had a GSTIN picks it up on its next edit.
    const customerGstin = current.customerGstin
      || (await Customer.findById(current.customer).select('gstin').session(session).lean())?.gstin
      || '';
    if (totals.gst.enabled && !customerGstin) throw needsGstin();
    const next = {
      customerName: body.customerName,
      customerAddress: body.customerAddress ?? current.customerAddress ?? '',
      customerGstin,
      siteAddress: body.siteAddress ?? '',
      deliveryPerson: body.deliveryPerson,
      items,
      notes: body.notes,
      ...totals,
    };

    const changes = diffBill(current, next);
    // Money received while editing, settled after the edit (same rules as "Record payment").
    const pay = body.payment;
    const wantsPay = Boolean(pay && (pay.amount > 0 || pay.useAdvance));
    const takePayment = async (bill, requestId) => {
      if (!wantsPay) return { bill };
      const customer = await Customer.findById(bill.customer).select('advanceBalance').session(session).lean();
      const usable = pay.useAdvance && (customer?.advanceBalance ?? 0) > 0 && bill.balanceDue > 0;
      if (!(pay.amount > 0) && !usable) return { bill };
      const paid = await applyBillPayment(bill, { amount: pay.amount, mode: pay.mode, useAdvance: pay.useAdvance, note: 'Received while editing the bill', requestId }, ctx, session);
      return { bill: paid.updated, payment: { cash: paid.cash, advance: paid.advance, excess: paid.excess } };
    };

    if (!changes.length) {
      if (!wantsPay) return { bill: current, changed: false };
      // Only a payment: nothing on the bill itself changed. The key on the ledger row stops a retry paying twice.
      const { bill, payment } = await takePayment(current, body.requestId);
      return { bill, changed: Boolean(payment), payment };
    }

    // Money: anything settled above the new total goes back to the customer as advance.
    const settled = roundMoney(current.paidAmount + current.advanceApplied);
    const excess = roundMoney(Math.max(0, settled - totals.total));
    const advanceBack = roundMoney(Math.min(excess, current.advanceApplied));
    const cashBack = roundMoney(excess - advanceBack);
    const paidAmount = roundMoney(current.paidAmount - cashBack);
    const advanceApplied = roundMoney(current.advanceApplied - advanceBack);
    const balanceDue = roundMoney(totals.total - paidAmount - advanceApplied);

    const at = new Date();
    const updated = await Bill.findOneAndUpdate(
      // Matching the state just read makes this atomic against a concurrent edit, payment or delete.
      { _id: id, ...ACTIVE, updatedAt: current.updatedAt, paidAmount: current.paidAmount, advanceApplied: current.advanceApplied },
      {
        $set: {
          ...next,
          customerWords: searchWords(next.customerName, current.customerPhone),
          paidAmount,
          advanceApplied,
          balanceDue,
          paymentStatus: paymentStatusOf(totals.total, balanceDue),
          updatedAt: at,
        },
        $push: { history: { at, by: ctx.user.id, byName: ctx.user.name, action: 'edit', changes, requestId: body.requestId } },
      },
      { returnDocument: 'after', runValidators: true, timestamps: false, session },
    ).lean();
    if (!updated) throw ApiError.conflict(EDIT_CONFLICT);

    // Stock: what the bill took before minus what it takes now, per product.
    await applyStockChanges([...stockChanges(current.items, 1), ...stockChanges(items, -1)], {
      type: 'sale_edit',
      ref: { kind: 'Bill', id: current._id, no: current.billNo },
      ctx,
    }, session);

    const batchId = newBatchId();
    const common = { customer: current.customer, bill: current._id, billNo: current.billNo, date: at, batchId, source: 'bill_edit' };
    await writePayments(
      [
        { ...common, kind: PAYMENT_KIND.ADVANCE_APPLIED, amount: -advanceBack, mode: LEDGER_MODE.ADVANCE, note: 'Bill reduced: advance returned' },
        { ...common, kind: PAYMENT_KIND.BILL_PAYMENT, amount: -cashBack, mode: LEDGER_MODE.ADJUSTMENT, note: 'Bill reduced: payment moved to advance' },
        { ...common, kind: PAYMENT_KIND.ADVANCE_DEPOSIT, amount: cashBack, mode: LEDGER_MODE.ADJUSTMENT, note: `Overpaid after editing bill ${current.billNo}` },
      ],
      ctx,
      session,
    );

    await adjustCustomer(current.customer, {
      advance: excess,
      totalBilled: roundMoney(totals.total - current.total),
      totalPaid: -excess,
      outstanding: roundMoney(balanceDue - current.balanceDue),
    }, session);

    await audit(ctx, {
      action: 'bill.update',
      entity: 'Bill',
      entityId: current._id,
      label: current.billNo,
      summary: `${changes.length} change${changes.length === 1 ? '' : 's'}${excess ? ` · ₹${excess} returned to advance` : ''}`,
      meta: { fields: changes.map((c) => c.label), fromTotal: current.total, toTotal: totals.total },
    }, session);

    const { bill: finalBill, payment } = await takePayment(updated);
    return { bill: finalBill, changed: true, movedToAdvance: excess, payment };
  });

  if (result.changed) invalidateCache(TAGS.SALES, TAGS.STOCK);
  return result;
}

// Payments on a bill

/**
 * Settles money on a bill inside the caller's transaction: the customer's advance first (when asked),
 * then cash; cash above what is pending goes to the customer's advance. Writes the ledger rows,
 * customer totals and audit entry. `requestId`, when given, goes on the first ledger row written.
 */
async function applyBillPayment(bill, { amount = 0, mode, useAdvance, date = new Date(), note, requestId }, ctx, session) {
  const customer = await Customer.findById(bill.customer).select('advanceBalance').session(session).lean();
  const advance = useAdvance ? roundMoney(Math.min(customer?.advanceBalance ?? 0, Math.max(0, bill.balanceDue))) : 0;
  const cash = roundMoney(Math.min(amount, Math.max(0, roundMoney(bill.balanceDue - advance))));
  const excess = roundMoney(amount - cash);
  const updated = await settleBill(bill, { cash, advance }, session);

  const batchId = newBatchId();
  const common = { customer: bill.customer, bill: bill._id, billNo: bill.billNo, date, batchId, source: 'bill_payment', note };
  const rows = [
    { ...common, kind: PAYMENT_KIND.ADVANCE_APPLIED, amount: advance, mode: LEDGER_MODE.ADVANCE },
    { ...common, kind: PAYMENT_KIND.BILL_PAYMENT, amount: cash, mode },
    { ...common, kind: PAYMENT_KIND.ADVANCE_DEPOSIT, amount: excess, mode, note: note || `Extra paid on bill ${bill.billNo}` },
  ].filter((r) => r.amount >= 0.005);
  if (rows.length && requestId) rows[0].requestId = requestId;
  await writePayments(rows, ctx, session);

  await adjustCustomer(bill.customer, {
    advance: roundMoney(excess - advance),
    totalPaid: roundMoney(cash + advance),
    outstanding: -roundMoney(cash + advance),
  }, session);

  await audit(ctx, {
    action: 'bill.payment',
    entity: 'Bill',
    entityId: bill._id,
    label: bill.billNo,
    summary: [cash && `₹${cash} ${mode}`, advance && `₹${advance} from advance`, excess && `₹${excess} to advance`].filter(Boolean).join(' · '),
  }, session);
  return { updated, cash, advance, excess };
}

/**
 * Records a later payment: optional advance first, then cash (cash above the due goes to advance).
 * `requestId` makes a retried request return the bill instead of paying twice.
 */
export async function addBillPayment(id, { amount, mode, useAdvance, date = new Date(), note, requestId }, ctx) {
  const isRecorded = (key) => Payment.exists({ requestId: key }).then(Boolean);
  if (requestId && (await isRecorded(requestId))) return { bill: await getBill(id), duplicate: true };

  const { duplicate: repeated, result: outcome } = await runOnceInTransaction(requestId, isRecorded, async (session) => {
    const bill = await Bill.findOne({ _id: id, ...ACTIVE }).session(session).lean();
    if (!bill) throw ApiError.notFound('Bill not found or deleted');
    if (bill.balanceDue <= 0) {
      throw ApiError.badRequest('This bill is already fully paid. Record extra money as an advance on the customer instead.');
    }
    if (startOfAppDay(date) < startOfAppDay(bill.date)) {
      throw ApiError.badRequest('A payment cannot be dated before its bill.', [{ field: 'date', message: 'Before the bill date' }]);
    }

    const customer = await Customer.findById(bill.customer).select('advanceBalance').session(session).lean();
    if (useAdvance && (customer?.advanceBalance ?? 0) <= 0 && !amount) throw ApiError.badRequest('This customer has no advance balance to use.');
    return applyBillPayment(bill, { amount, mode, useAdvance, date, note, requestId }, ctx, session);
  });
  if (repeated) return { bill: await getBill(id), duplicate: true };

  invalidateCache(TAGS.SALES);
  // The settled bill is already in hand: no second read of the bill, its payments and customer.
  const { updated: bill, ...rest } = outcome;
  return { bill, ...rest, duplicate: false };
}

// Recycle bin

const RETENTION_MS = BILL_RETENTION_DAYS * 24 * 60 * 60 * 1000;
const BIN_FIELDS = `${LIST_FIELDS} deletedAt retainedAt deletedByName`;
const NOT_IN_BIN = 'Bill not found in the recycle bin';

/**
 * Bills in the recycle bin: deleted ones (the TTL index purges them after the retention period) and
 * ones retained as completed sales within the same period (those are never purged; see the model).
 */
const inBin = () => ({
  $or: [
    { deletedAt: { $ne: null } },
    { retainedAt: { $gte: new Date(Date.now() - RETENTION_MS) }, binClearedAt: null },
  ],
});

/** Money settled on a bill: cash applied plus advance applied. A retained bill stays a sale for this much. */
const settledOf = (bill) => roundMoney(bill.paidAmount + bill.advanceApplied);

/** Where a bill stands with the bin, for the detail page and the bin list. */
function binState(bill) {
  const retained = Boolean(bill.retainedAt);
  const binnedAt = bill.deletedAt ?? bill.retainedAt ?? null;
  const expiresAt = binnedAt ? new Date(new Date(binnedAt).getTime() + RETENTION_MS) : null;
  const inBinNow = Boolean(bill.deletedAt) || (retained && !bill.binClearedAt && expiresAt > new Date());
  return { retained, binnedAt, expiresAt, inBin: inBinNow };
}

/**
 * Moves a bill to the recycle bin. Stock stays sold either way (the goods have left the shop).
 * - advance / cash: the money is settled: used advance goes back, cash paid is credited to advance or refunded.
 * - retain: the sale stands. Payments stay exactly as recorded; only the unpaid part (if any) stops being owed.
 */
export async function deleteBill(id, { refundTo, refundMode }, ctx) {
  const result = await runInTransaction(async (session) => {
    const bill = await Bill.findOne({ _id: id, ...ACTIVE }).session(session).lean();
    if (!bill) throw ApiError.notFound('Bill not found or already deleted');
    if (refundTo === 'retain') return retainBill(bill, ctx, session);

    const at = new Date();
    const deleted = await Bill.findOneAndUpdate(
      { _id: id, ...ACTIVE, paidAmount: bill.paidAmount, advanceApplied: bill.advanceApplied },
      {
        $set: { deletedAt: at, deletedBy: ctx.user.id, deletedByName: ctx.user.name },
        $push: { history: { at, by: ctx.user.id, byName: ctx.user.name, action: 'delete', note: '', changes: [] } },
      },
      { returnDocument: 'after', timestamps: false, session },
    ).lean();
    if (!deleted) throw ApiError.conflict('This bill changed while it was being deleted. Please reload and try again.');

    const toAdvance = refundTo === 'advance';
    const batchId = newBatchId();
    const common = { customer: bill.customer, bill: bill._id, billNo: bill.billNo, date: at, batchId, source: 'bill_delete' };
    await writePayments(
      [
        { ...common, kind: PAYMENT_KIND.ADVANCE_APPLIED, amount: -bill.advanceApplied, mode: LEDGER_MODE.ADVANCE, note: 'Bill deleted: advance returned' },
        toAdvance
          ? { ...common, kind: PAYMENT_KIND.BILL_PAYMENT, amount: -bill.paidAmount, mode: LEDGER_MODE.ADJUSTMENT, note: 'Bill deleted: payment moved to advance' }
          : { ...common, kind: PAYMENT_KIND.BILL_PAYMENT, amount: -bill.paidAmount, mode: refundMode, note: 'Bill deleted: payment refunded' },
        toAdvance
          ? { ...common, kind: PAYMENT_KIND.ADVANCE_DEPOSIT, amount: bill.paidAmount, mode: LEDGER_MODE.ADJUSTMENT, note: `Paid on deleted bill ${bill.billNo}` }
          : null,
      ].filter(Boolean),
      ctx,
      session,
    );

    await adjustCustomer(bill.customer, {
      advance: roundMoney(bill.advanceApplied + (toAdvance ? bill.paidAmount : 0)),
      billCount: -1,
      totalBilled: -bill.total,
      totalPaid: -settledOf(bill),
      outstanding: -bill.balanceDue,
    }, session);

    await audit(ctx, {
      action: 'bill.delete',
      entity: 'Bill',
      entityId: bill._id,
      label: bill.billNo,
      summary: `Moved to the recycle bin${bill.paidAmount ? ` · ₹${bill.paidAmount} ${toAdvance ? 'credited to advance' : `refunded (${refundMode})`}` : ''}`,
    }, session);
    return deleted;
  });

  invalidateCache(TAGS.SALES);
  logger.info('Bill deleted', { billNo: result.billNo, retained: Boolean(result.retainedAt) });
  return result;
}

/**
 * Retains a fully paid bill as a completed sale (in deleteBill's transaction). No ledger rows
 * are written: the original payments keep their date, amount and method, and the advance used stays
 * used. The sale now counts for what was settled; the unpaid part leaves the customer's balance.
 * The history entry records the settled amount, so ledgers can rebuild the bill's value over time.
 */
async function retainBill(bill, ctx, session) {
  const settled = settledOf(bill);
  if (settled <= 0) throw ApiError.badRequest('Nothing was paid on this bill, so there is no completed sale to retain.');
  if (bill.balanceDue > 0) throw ApiError.badRequest('Only a fully paid bill can be retained as a completed sale.');

  const at = new Date();
  const retained = await Bill.findOneAndUpdate(
    { _id: bill._id, ...ACTIVE, paidAmount: bill.paidAmount, advanceApplied: bill.advanceApplied },
    {
      $set: { retainedAt: at, binClearedAt: null, deletedBy: ctx.user.id, deletedByName: ctx.user.name },
      $push: {
        history: {
          at, by: ctx.user.id, byName: ctx.user.name, action: 'delete', note: 'Retained as a completed sale',
          changes: [{ field: 'retained', label: 'Sale amount', from: bill.total, to: settled }],
        },
      },
    },
    { returnDocument: 'after', timestamps: false, session },
  ).lean();
  if (!retained) throw ApiError.conflict('This bill changed while it was being deleted. Please reload and try again.');

  // Only the unpaid part comes off: what was settled stays billed and paid.
  await adjustCustomer(bill.customer, { billCount: -1, totalBilled: -bill.balanceDue, outstanding: -bill.balanceDue }, session);

  await audit(ctx, {
    action: 'bill.delete',
    entity: 'Bill',
    entityId: bill._id,
    label: bill.billNo,
    summary: `Moved to the recycle bin · retained as a completed sale of ₹${settled}${bill.balanceDue > 0 ? ` · ₹${bill.balanceDue} pending cancelled` : ''}`,
  }, session);
  return retained;
}

export async function listDeletedBills({ page, limit, search }) {
  const filter = { $and: [inBin(), searchFilter(search)] };
  const project = Object.fromEntries(BIN_FIELDS.split(' ').map((f) => [f, 1]));
  const [rows, total] = await Promise.all([
    Bill.aggregate([
      { $match: filter },
      { $addFields: { binnedAt: { $ifNull: ['$deletedAt', '$retainedAt'] } } },
      { $sort: { binnedAt: -1, _id: -1 } },
      { $skip: (page - 1) * limit },
      { $limit: limit },
      { $project: { ...project, binnedAt: 1 } },
    ]),
    Bill.countDocuments(filter),
  ]);
  return { data: rows.map((row) => ({ ...row, ...binState(row) })), meta: buildPaginationMeta({ page, limit, total }) };
}

const BIN_ROW_FIELDS = 'billNo customer total paidAmount advanceApplied balanceDue retainedAt';

/**
 * Restores one binned bill (in the caller's transaction); stock is untouched either way.
 * - Deleted: money was settled on delete, so it comes back unpaid for its full total.
 * - Retained: payments were never touched, so it comes back exactly as it was, still owing its unpaid part.
 */
async function reviveBill(bill, ctx, at, session) {
  if (bill.retainedAt) return reviveRetained(bill, ctx, at, session);
  const revived = await Bill.findOneAndUpdate(
    { _id: bill._id, deletedAt: { $ne: null } },
    {
      $set: {
        deletedAt: null,
        deletedBy: null,
        deletedByName: '',
        paidAmount: 0,
        advanceApplied: 0,
        balanceDue: bill.total,
        paymentStatus: paymentStatusOf(bill.total, bill.total),
      },
      $push: { history: { at, by: ctx.user.id, byName: ctx.user.name, action: 'restore', note: '', changes: [] } },
    },
    { returnDocument: 'after', timestamps: false, session },
  ).lean();
  if (!revived) return null;
  await adjustCustomer(bill.customer, { billCount: 1, totalBilled: bill.total, outstanding: bill.total }, session);
  await audit(ctx, { action: 'bill.restore', entity: 'Bill', entityId: bill._id, label: bill.billNo, summary: 'Restored from the recycle bin as unpaid' }, session);
  return revived;
}

async function reviveRetained(bill, ctx, at, session) {
  const revived = await Bill.findOneAndUpdate(
    { _id: bill._id, deletedAt: null, retainedAt: bill.retainedAt, binClearedAt: null },
    {
      $set: { retainedAt: null, deletedBy: null, deletedByName: '' },
      $push: {
        history: {
          at, by: ctx.user.id, byName: ctx.user.name, action: 'restore', note: 'Payments kept as they were',
          changes: [{ field: 'retained', label: 'Sale amount', from: settledOf(bill), to: bill.total }],
        },
      },
    },
    { returnDocument: 'after', timestamps: false, session },
  ).lean();
  if (!revived) return null;
  await adjustCustomer(bill.customer, { billCount: 1, totalBilled: bill.balanceDue, outstanding: bill.balanceDue }, session);
  await audit(ctx, { action: 'bill.restore', entity: 'Bill', entityId: bill._id, label: bill.billNo, summary: 'Restored from the recycle bin with its payments as they were' }, session);
  return revived;
}

/** Takes a bill out of the bin (see reviveBill). */
export async function restoreBill(id, ctx) {
  const bill = await runInTransaction(async (session) => {
    const current = await Bill.findOne({ _id: id, ...inBin() }).select(BIN_ROW_FIELDS).session(session).lean();
    if (!current) throw ApiError.notFound(NOT_IN_BIN);
    const revived = await reviveBill(current, ctx, new Date(), session);
    if (!revived) throw ApiError.conflict('This bill changed while it was being restored. Please reload and try again.');
    return revived;
  });
  invalidateCache(TAGS.SALES);
  return bill;
}

/**
 * Takes bills out of the bin for good. A deleted bill is removed; its ledger and stock rows stay and
 * net to nothing, so statements still add up. A retained bill is a completed sale its payments
 * depend on, so it is only hidden: it stays in the ledgers and reports.
 */
async function clearFromBin(rows, ctx) {
  const retained = rows.filter((r) => r.retainedAt).map((r) => r._id);
  const deleted = rows.filter((r) => !r.retainedAt).map((r) => r._id);
  const [gone, hidden] = await Promise.all([
    deleted.length ? Bill.deleteMany({ _id: { $in: deleted }, deletedAt: { $ne: null } }) : { deletedCount: 0 },
    retained.length
      ? Bill.updateMany({ _id: { $in: retained }, deletedAt: null, retainedAt: { $ne: null }, binClearedAt: null }, { $set: { binClearedAt: new Date() } }, { timestamps: false })
      : { modifiedCount: 0 },
  ]);
  await auditMany(ctx, rows.map((row) => ({
    action: 'bill.purge',
    entity: 'Bill',
    entityId: row._id,
    label: row.billNo,
    summary: row.retainedAt ? 'Removed from the recycle bin · kept in the books as a completed sale' : 'Deleted permanently',
  })));
  invalidateCache(TAGS.SALES);
  return gone.deletedCount + hidden.modifiedCount;
}

export async function purgeBill(id, ctx) {
  const bill = await Bill.findOne({ _id: id, ...inBin() }).select('billNo retainedAt').lean();
  if (!bill) throw ApiError.notFound(NOT_IN_BIN);
  if (!(await clearFromBin([bill], ctx))) throw ApiError.conflict('This bill changed while it was being deleted. Please reload and try again.');
  return bill;
}

/** Restores several binned bills; ids no longer in the bin are skipped. Returns how many came back. */
export async function restoreBills(ids, ctx) {
  const count = await runInTransaction(async (session) => {
    const rows = await Bill.find({ _id: { $in: ids }, ...inBin() }).select(BIN_ROW_FIELDS).session(session).lean();
    if (!rows.length) throw ApiError.notFound('None of these bills are in the recycle bin');
    const at = new Date();
    let restored = 0;
    for (const row of rows) if (await reviveBill(row, ctx, at, session)) restored += 1;
    return restored;
  });
  invalidateCache(TAGS.SALES);
  return count;
}

/** Clears several binned bills for good (see clearFromBin); ids no longer in the bin are skipped. */
export async function purgeBills(ids, ctx) {
  const rows = await Bill.find({ _id: { $in: ids }, ...inBin() }).select('billNo retainedAt').lean();
  if (!rows.length) throw ApiError.notFound('None of these bills are in the recycle bin');
  return clearFromBin(rows, ctx);
}
