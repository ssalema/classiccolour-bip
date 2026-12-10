import mongoose from 'mongoose';
import { Purchase } from '../../models/Purchase.js';
import { Company } from '../../models/Company.js';
import { Product } from '../../models/Product.js';
import { PriceHistory } from '../../models/PriceHistory.js';
import { SupplierPayment } from '../../models/SupplierPayment.js';
import { PAYMENT_STATUS, PURCHASE_PREFIX } from '../../constants/index.js';
import { logger } from '../../config/logger.js';
import { ApiError } from '../../utils/ApiError.js';
import { lineAmount, paymentStatusOf, roundMoney, roundOffOf, roundQty, sumMoney } from '../../utils/money.js';
import { buildPaginationMeta, dateRange, escapeRegex, searchWords, sortSpec, wordPrefixFilter } from '../../utils/query.js';
import { isDuplicateKey, runInTransaction, runOnceInTransaction } from '../../services/transaction.js';
import { allocateNumber, numberContext, resyncCounter } from '../../services/numbering.js';
import { applyStockChanges, loadProducts } from '../../services/inventory.js';
import { adjustCompany, newBatchId } from '../../services/ledger.js';
import { audit, createdByFields } from '../../services/audit.js';
import { cached, invalidateCache, TAGS } from '../../services/cache.js';
import { getSettingsDoc } from '../settings/setting.service.js';
import { settlePurchase, writeSupplierPayments } from './purchaseSettlement.js';

const MAX_NUMBER_ATTEMPTS = 3;
const LIST_FIELDS = 'purchaseNo invoiceNo date company companyName total paidAmount balanceDue paymentStatus gst.enabled gst.itemWise gst.percent gst.cgstPercent gst.sgstPercent items.productName createdByName createdAt updatedAt';

/** Normalised supplier invoice number used for the per-supplier uniqueness index. */
const invoiceKeyOf = (invoiceNo) => invoiceNo?.toUpperCase().replace(/[^A-Z0-9]/g, '') || undefined;

const invoiceTaken = (invoiceNo) =>
  ApiError.conflict(`Invoice ${invoiceNo} from this company is already entered`, [{ field: 'invoiceNo', message: 'Invoice already entered' }]);

const purchaseNumbering = async () => {
  const settings = await getSettingsDoc();
  return { prefix: PURCHASE_PREFIX, digits: settings.billing?.sequenceDigits ?? 4, fyStartMonth: settings.billing?.fyStartMonth ?? 4 };
};

// Items

/**
 * A row's GST on its taxable amount, split equally into CGST and SGST (each rounded to the paisa,
 * so the two halves always match). Zero when the purchase has GST off.
 */
function rowGst(amount, gstPercent, enabled) {
  const percent = enabled ? Number(gstPercent) || 0 : 0;
  const cgst = roundMoney((amount * (percent / 2)) / 100);
  return { gstPercent: percent, cgst, sgst: cgst, taxAmount: roundMoney(cgst * 2) };
}

function buildItems(rows, products, keepIds = new Set(), gstEnabled = false) {
  return rows.map((row) => {
    const product = products.get(String(row.product));
    const qty = roundQty(row.qty);
    const discountAmount = roundMoney(row.discountAmount ?? 0);
    const amount = roundMoney(Math.max(0, lineAmount(row.qty, row.rate, row.discountPercent) - discountAmount));
    return {
      _id: row._id && keepIds.has(String(row._id)) ? new mongoose.Types.ObjectId(row._id) : new mongoose.Types.ObjectId(),
      product: product._id,
      productName: product.name,
      qty,
      rate: roundMoney(row.rate),
      discountPercent: row.discountPercent ?? 0,
      discountAmount,
      // Unit cost after the row discount, spread over the qty.
      netRate: qty > 0 ? roundMoney(amount / qty) : roundMoney(row.rate),
      // Taxable value of the row; GST is charged on it at the row's own rate.
      amount,
      ...rowGst(amount, row.gstPercent, gstEnabled),
    };
  });
}

/**
 * Subtotal (qty × rate), row discounts, GST and the total. GST is product-wise: each row is taxed at
 * its own rate (see buildItems) and CGST / SGST here are the sums of the rows' halves.
 * `percent` is the rate when every row shares one (for the "GST 18%" tag), else 0.
 * GST off stores zero rates, so a later toggle starts clean.
 */
function purchaseTotals(items, gst = {}, roundOffMode = 'none') {
  const subtotal = sumMoney(items.map((i) => roundMoney(i.qty * i.rate)));
  const net = sumMoney(items.map((i) => i.amount));
  const enabled = Boolean(gst.enabled);
  const cgst = enabled ? sumMoney(items.map((i) => i.cgst)) : 0;
  const sgst = enabled ? sumMoney(items.map((i) => i.sgst)) : 0;
  const rates = new Set(items.map((i) => i.gstPercent));
  const percent = enabled && rates.size === 1 ? [...rates][0] : 0;
  const half = percent / 2;
  const exact = roundMoney(net + cgst + sgst);
  const roundOff = roundOffOf(exact, roundOffMode);
  return {
    subtotal,
    discount: roundMoney(subtotal - net),
    gst: { enabled, itemWise: enabled, percent, cgstPercent: half, sgstPercent: half, cgst, sgst },
    roundOff,
    total: roundMoney(exact + roundOff),
  };
}

/**
 * Rows typed as a name (no product picked): reuse the product with that name (any case) or create
 * it, inside the purchase's transaction so a failed save leaves no stray product. New products start
 * with no stock and no prices: the purchase adds the stock and sets the purchase price.
 */
async function resolveTypedProducts(rows, ctx, session) {
  const typed = [...new Map(rows.filter((r) => !r.product).map((r) => [r.productName.toLowerCase(), r.productName])).values()];
  if (!typed.length) return rows;
  const found = await Product.find({ name: { $in: typed } })
    .collation({ locale: 'en', strength: 2 })
    .select('name')
    .session(session)
    .lean();
  const byName = new Map(found.map((p) => [p.name.toLowerCase(), p._id]));
  for (const name of typed) {
    if (byName.has(name.toLowerCase())) continue;
    const [doc] = await Product.create([{ name, stock: 0, ...createdByFields(ctx) }], { session });
    byName.set(name.toLowerCase(), doc._id);
    await audit(ctx, { action: 'product.create', entity: 'Product', entityId: doc._id, label: doc.name, summary: 'Added from a purchase' }, session);
  }
  return rows.map((r) => (r.product ? r : { ...r, product: byName.get(r.productName.toLowerCase()) }));
}

// Stock is valued at the cost after discount (older rows have no netRate: their rate is the cost).
const unitCostOf = (i) => i.netRate ?? i.rate;
const stockIn = (items, sign) => items.map((i) => ({ product: i.product, qty: roundQty(sign * i.qty), unitCost: sign > 0 ? unitCostOf(i) : null }));

/**
 * Purchase price for products left with no purchase (their last one was deleted or edited away):
 * the latest price typed in by hand, else the price from before any purchase set it.
 * Products with no price history keep their current price (not in the map).
 */
async function priceWithoutPurchases(products, session) {
  const result = new Map();
  for (const product of products) {
    const manual = await PriceHistory.findOne({ product: product._id, field: 'purchasePrice', source: 'manual' })
      .sort({ createdAt: -1, _id: -1 })
      .select('to')
      .session(session)
      .lean();
    if (manual) {
      result.set(String(product._id), manual.to);
      continue;
    }
    const firstFromPurchase = await PriceHistory.findOne({ product: product._id, field: 'purchasePrice', source: { $ne: 'manual' } })
      .sort({ createdAt: 1, _id: 1 })
      .select('from')
      .session(session)
      .lean();
    if (firstFromPurchase) result.set(String(product._id), firstFromPurchase.from ?? 0);
  }
  return result;
}

/**
 * Sets each product's purchase price to the cost after discount (before GST) on its latest purchase
 * (by date, then save time).
 * Selling price is never touched. Price changes are logged.
 */
async function refreshPurchasePrices(productIds, { source, ref, ctx }, session) {
  const ids = [...new Set(productIds.map(String))].map((id) => new mongoose.Types.ObjectId(id));
  if (!ids.length) return;

  // Latest row per product in one pass: newest purchase first, then its last row for that product.
  // Sequential: a transaction session runs one operation at a time.
  const latestRows = await Purchase.aggregate([
    { $match: { 'items.product': { $in: ids } } },
    { $project: { date: 1, createdAt: 1, items: { product: 1, rate: 1, netRate: 1 } } },
    { $unwind: { path: '$items', includeArrayIndex: 'row' } },
    { $match: { 'items.product': { $in: ids } } },
    { $sort: { date: -1, createdAt: -1, _id: -1, row: -1 } },
    { $group: { _id: '$items.product', rate: { $first: { $ifNull: ['$items.netRate', '$items.rate'] } }, date: { $first: '$date' } } },
  ]).session(session);
  const products = await Product.find({ _id: { $in: ids } }).select('purchasePrice lastPurchaseAt').session(session).lean();
  const latest = new Map(latestRows.map((r) => [String(r._id), r]));
  const fallback = await priceWithoutPurchases(products.filter((p) => !latest.has(String(p._id))), session);

  const updates = [];
  const history = [];
  for (const product of products) {
    const row = latest.get(String(product._id));
    const rate = row ? row.rate : (fallback.get(String(product._id)) ?? product.purchasePrice);
    const lastPurchaseAt = row ? row.date : null;
    if (rate === product.purchasePrice && String(lastPurchaseAt) === String(product.lastPurchaseAt)) continue;
    updates.push({ updateOne: { filter: { _id: product._id }, update: { $set: { purchasePrice: rate, lastPurchaseAt } } } });
    if (rate !== product.purchasePrice) {
      history.push({ product: product._id, field: 'purchasePrice', from: product.purchasePrice, to: rate, source, ref, by: ctx.user?.id, byName: ctx.user?.name ?? '' });
    }
  }
  if (updates.length) await Product.bulkWrite(updates, { session });
  if (history.length) await PriceHistory.insertMany(history, { session });
}

/**
 * Saves the GST % used on a GST purchase as the product's own rate, for products that have none yet,
 * so the next purchase fills it in. A rate already set (by hand or an earlier purchase) is kept.
 */
async function rememberGstRates(items, session) {
  const rates = new Map();
  for (const i of items) if (i.gstPercent > 0) rates.set(String(i.product), i.gstPercent);
  if (!rates.size) return;
  await Product.bulkWrite(
    [...rates].map(([id, gstPercent]) => ({
      updateOne: {
        filter: { _id: new mongoose.Types.ObjectId(id), $or: [{ gstPercent: { $exists: false } }, { gstPercent: { $lte: 0 } }] },
        update: { $set: { gstPercent } },
      },
    })),
    { session },
  );
}

// Reads

function buildFilter({ search, from, to, company, product, status }) {
  const filter = {};
  if (status) filter.paymentStatus = status;
  if (company) filter.company = new mongoose.Types.ObjectId(company);
  if (product) filter['items.product'] = new mongoose.Types.ObjectId(product);
  const date = dateRange(from, to);
  if (date) filter.date = date;
  if (search) {
    // Index-backed: purchase number prefix, or typed words matching company, product or invoice words.
    const byNumber = { purchaseNo: new RegExp(`^${escapeRegex(search.toUpperCase())}`) };
    const byWords = wordPrefixFilter('searchWords', search);
    filter.$or = byWords ? [byNumber, byWords] : [byNumber];
  }
  return filter;
}

/** Search words for a purchase: company, product names, invoice number and its compact form. */
export const purchaseWords = ({ companyName, invoiceNo, items }) =>
  searchWords(companyName, invoiceNo ?? '', invoiceKeyOf(invoiceNo) ?? '', ...items.map((i) => i.productName));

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
    ]).option(scanLimit(search));
    const base = row ?? { totalAmount: 0, paid: 0, due: 0, count: 0, unpaidCount: 0 };
    return { ...base, totalAmount: roundMoney(base.totalAmount), paid: roundMoney(base.paid), due: roundMoney(base.due) };
  }, [TAGS.PURCHASES]);
}

/** Time cap for searches: a safety net so a bad query can't tie up the database (becomes a 400). */
const SEARCH_MAX_TIME_MS = 5000;
const scanLimit = (search) => (search ? { maxTimeMS: SEARCH_MAX_TIME_MS } : {});

export async function listPurchases(query) {
  const { page, limit, sort, order, summary: withSummary } = query;
  const filter = buildFilter(query);
  const limits = scanLimit(query.search);
  // The summary already counts the filtered set, so the separate count only runs without it.
  const [rows, total, summary] = await Promise.all([
    Purchase.find(filter, null, limits).sort(sortSpec(sort, order)).skip((page - 1) * limit).limit(limit).select(LIST_FIELDS).lean(),
    withSummary ? null : Purchase.countDocuments(filter, limits),
    withSummary ? summarizePurchases(query) : null,
  ]);
  const meta = buildPaginationMeta({ page, limit, total: withSummary ? summary.count : total });
  if (summary) meta.summary = summary;
  return { data: rows, meta };
}

export async function getPurchase(id) {
  const purchase = await Purchase.findById(id).lean();
  if (!purchase) throw ApiError.notFound('Purchase not found');
  const [payments, products] = await Promise.all([
    SupplierPayment.find({ purchase: id }).sort({ date: -1, _id: -1 }).lean(),
    Product.find({ _id: { $in: purchase.items.map((i) => i.product) } }).select('stock gstPercent').lean(),
  ]);
  // Each row carries its product's stock and saved GST % today, so the editor can treat it like a freshly picked product.
  const productOf = new Map(products.map((p) => [String(p._id), p]));
  const items = purchase.items.map((i) => {
    const p = productOf.get(String(i.product));
    return { ...i, currentStock: p?.stock ?? 0, productGstPercent: p?.gstPercent ?? 0 };
  });
  return { ...purchase, items, payments };
}

// Create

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
      invalidateCache(TAGS.PURCHASES, TAGS.STOCK);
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
  const { company: companyId, invoiceNo, date, items: rows, gst, notes, payment, requestId } = body;
  const company = await Company.findById(companyId).select('name gstin').session(session).lean();
  if (!company) throw ApiError.badRequest('The selected company no longer exists');

  const resolved = await resolveTypedProducts(rows, ctx, session);
  const products = await loadProducts(resolved.map((r) => r.product), session, { activeOnly: true });
  const items = buildItems(resolved, products, new Set(), gst.enabled);
  const totals = purchaseTotals(items, gst, body.roundOff);
  if (totals.gst.enabled && !company.gstin) throw needsGstin();
  const { total } = totals;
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
      searchWords: purchaseWords({ companyName: company.name, invoiceNo, items }),
      date,
      items,
      ...totals,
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
  await rememberGstRates(items, session);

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

  const { requestId: _key, searchWords: _w, ...saved } = purchase.toObject();
  return saved;
}

// Edit

/** A GST purchase needs the supplier's GSTIN. `field: 'gstin'` tells the editor to open the company form. */
const NEEDS_GSTIN = "Add the company's GSTIN to save a GST purchase.";
const needsGstin = () => ApiError.badRequest(NEEDS_GSTIN, [{ field: 'gstin', message: NEEDS_GSTIN }]);

const EDIT_CONFLICT = 'This purchase was changed somewhere else after you opened it. Reload it and make your changes again.';

// Same shape as a bill's item snapshot, so both histories render alike.
const itemSnapshot = ({ productName, qty, rate, discountPercent, discountAmount, amount, gstPercent, taxAmount }) => ({
  description: productName, qty, rate, discountPercent, discountAmount, amount, ...(gstPercent > 0 ? { gstPercent, taxAmount } : {}),
});

/** Total GST rate of a purchase-level gst block (older purchases store only the halves). */
const gstRateOf = (g) => Number(g?.percent ?? (Number(g?.cgstPercent) || 0) + (Number(g?.sgstPercent) || 0)) || 0;

function diffPurchase(current, next) {
  const changes = [];
  const add = (field, label, from, to) => String(from ?? '') !== String(to ?? '') && changes.push({ field, label, from, to });
  add('invoiceNo', 'Invoice no.', current.invoiceNo, next.invoiceNo);
  if (current.date.getTime() !== next.date.getTime()) changes.push({ field: 'date', label: 'Date', from: current.date, to: next.date });
  const old = new Map(current.items.map((i) => [String(i._id), i]));
  next.items.forEach((item, idx) => {
    const prev = old.get(String(item._id));
    const row = `Item ${idx + 1}`;
    if (!prev) return changes.push({ field: `items.${item._id}`, label: `${row} added`, from: null, to: itemSnapshot(item) });
    old.delete(String(item._id));
    if (String(prev.product) !== String(item.product)) add(`items.${item._id}.product`, `${row} product`, prev.productName, item.productName);
    add(`items.${item._id}.qty`, `${row} qty`, prev.qty, item.qty);
    add(`items.${item._id}.rate`, `${row} rate`, prev.rate, item.rate);
    add(`items.${item._id}.discountPercent`, `${row} discount %`, prev.discountPercent ?? 0, item.discountPercent);
    add(`items.${item._id}.discountAmount`, `${row} discount`, prev.discountAmount ?? 0, item.discountAmount ?? 0);
    // Row rates only matter while GST is on both before and after (switching it is logged once below).
    // Rows saved before product-wise GST were charged the purchase's one rate.
    if (current.gst?.enabled && next.gst.enabled) add(`items.${item._id}.gstPercent`, `${row} GST %`, prev.gstPercent ?? gstRateOf(current.gst), item.gstPercent);
    return null;
  });
  current.items.forEach((prev, idx) => {
    if (old.has(String(prev._id))) changes.push({ field: `items.${prev._id}`, label: `Item ${idx + 1} removed`, from: itemSnapshot(prev), to: null });
  });
  const gstLabel = (g) => {
    if (!g?.enabled) return 'Off';
    return gstRateOf(g) ? `${gstRateOf(g)}%` : 'Product-wise';
  };
  add('gst', 'GST', gstLabel(current.gst), gstLabel(next.gst));
  add('roundOff', 'Round off', current.roundOff ?? 0, next.roundOff ?? 0);
  add('notes', 'Notes', current.notes, next.notes);
  add('total', 'Total amount', current.total, next.total);
  return changes;
}

/** Records money paid on a purchase as it is edited, dated today. Returns the purchase after the payment. */
async function payWhileEditing(purchase, body, amount, ctx, session) {
  const settled = await settlePurchase(purchase, amount, session);
  const { mode, reference } = body.payment;
  await writeSupplierPayments(
    [{ company: purchase.company, purchase: purchase._id, purchaseNo: purchase.purchaseNo, invoiceNo: settled.invoiceNo, amount, mode, reference, date: new Date(), note: 'Paid while editing the purchase', batchId: newBatchId(), requestId: body.requestId }],
    ctx,
    session,
  );
  await adjustCompany(purchase.company, { totalPaid: amount, outstanding: -amount }, session);
  await audit(ctx, { action: 'purchase.payment', entity: 'Purchase', entityId: purchase._id, label: purchase.purchaseNo, summary: `₹${amount} ${mode}` }, session);
  return settled;
}

/**
 * Edits a purchase: stock is re-diffed per product (can't remove stock already sold)
 * and the total can't drop below what was already paid. Money paid in the same save is recorded on top.
 */
export async function updatePurchase(id, body, ctx) {
  try {
    const result = await runInTransaction(async (session) => {
      const current = await Purchase.findOne({ _id: id }).session(session).lean();
      if (!current) throw ApiError.notFound('Purchase not found');
      // Retry of a save that already went through (response lost): report it, don't refuse it.
      // A save that only recorded a payment leaves no history entry, but its payment carries the requestId.
      if (body.requestId && (current.history?.some((h) => h.requestId === body.requestId) || (await SupplierPayment.exists({ requestId: body.requestId }).session(session)))) {
        return { purchase: current, changed: false, replayed: true };
      }
      if (body.updatedAt && current.updatedAt?.getTime() !== body.updatedAt.getTime()) throw ApiError.conflict(EDIT_CONFLICT);

      const rows = await resolveTypedProducts(body.items, ctx, session);
      const products = await loadProducts(rows.map((r) => r.product), session);
      const onPurchase = new Set(current.items.map((i) => String(i.product)));
      for (const p of products.values()) {
        if (!p.isActive && !onPurchase.has(String(p._id))) throw ApiError.badRequest(`"${p.name}" is inactive. Activate it in Products first.`);
      }
      const items = buildItems(rows, products, new Set(current.items.map((i) => String(i._id))), body.gst.enabled);
      const totals = purchaseTotals(items, body.gst, body.roundOff);
      if (totals.gst.enabled && !(await Company.findById(current.company).select('gstin').session(session).lean())?.gstin) throw needsGstin();
      const { total } = totals;
      if (total < current.paidAmount - 0.004) {
        throw ApiError.badRequest(`The total cannot be less than ₹${current.paidAmount} already paid. Void a payment first.`);
      }
      const balanceDue = roundMoney(total - current.paidAmount);
      const payAmount = roundMoney(body.payment?.amount ?? 0);
      if (payAmount > balanceDue + 0.004) {
        throw ApiError.badRequest(`Only ₹${balanceDue} is pending on this purchase.`, [{ field: 'payment.amount', message: 'More than the amount pending' }]);
      }
      const next = { invoiceNo: body.invoiceNo, date: body.date, items, notes: body.notes, ...totals };
      const changes = diffPurchase(current, next);
      if (!changes.length && !payAmount) return { purchase: current, changed: false };
      if (!changes.length) return { purchase: await payWhileEditing(current, body, payAmount, ctx, session), changed: true };

      const at = new Date();
      const updated = await Purchase.findOneAndUpdate(
        { _id: id, updatedAt: current.updatedAt, paidAmount: current.paidAmount },
        {
          $set: { ...next, invoiceKey: invoiceKeyOf(body.invoiceNo), searchWords: purchaseWords({ companyName: current.companyName, invoiceNo: body.invoiceNo, items }), balanceDue, paymentStatus: paymentStatusOf(total, balanceDue), updatedAt: at },
          $push: { history: { at, by: ctx.user.id, byName: ctx.user.name, action: 'edit', changes, requestId: body.requestId } },
        },
        { returnDocument: 'after', runValidators: true, timestamps: false, session },
      ).lean();
      if (!updated) throw ApiError.conflict(EDIT_CONFLICT);

      const ref = { kind: 'Purchase', id: current._id, no: current.purchaseNo };
      await applyStockChanges([...stockIn(current.items, -1), ...stockIn(items, 1)], {
        type: 'purchase_edit',
        ref,
        ctx,
      }, session);
      await refreshPurchasePrices([...current.items, ...items].map((i) => i.product), { source: 'purchase_edit', ref, ctx }, session);
      await rememberGstRates(items, session);
      await adjustCompany(current.company, { totalPurchased: roundMoney(total - current.total), outstanding: roundMoney(balanceDue - current.balanceDue) }, session, { lastPurchaseAt: body.date });
      await audit(ctx, {
        action: 'purchase.update',
        entity: 'Purchase',
        entityId: current._id,
        label: current.purchaseNo,
        summary: `${changes.length} change${changes.length === 1 ? '' : 's'}`,
        meta: { fields: changes.map((c) => c.label), fromTotal: current.total, toTotal: total },
      }, session);
      const purchase = payAmount ? await payWhileEditing(updated, body, payAmount, ctx, session) : updated;
      return { purchase, changed: true };
    });
    if (result.changed) invalidateCache(TAGS.PURCHASES, TAGS.STOCK);
    return result;
  } catch (err) {
    if (isDuplicateKey(err, 'invoiceKey')) throw invoiceTaken(body.invoiceNo);
    throw err;
  }
}

// Delete

/**
 * Deletes a purchase for good: its stock is taken back out and purchase prices fall back to the
 * latest remaining purchase. Blocked while it has active payments (void them first).
 */
export async function deletePurchase(id, ctx) {
  const purchase = await runInTransaction(async (session) => {
    const current = await Purchase.findOne({ _id: id }).session(session).lean();
    if (!current) throw ApiError.notFound('Purchase not found');
    if (current.paidAmount > 0) {
      throw ApiError.conflict(`₹${current.paidAmount} has been paid on this purchase. Void those payments first, then delete it.`);
    }
    const removed = await Purchase.findOneAndDelete({ _id: id, paidAmount: 0, updatedAt: current.updatedAt }, { session }).lean();
    if (!removed) throw ApiError.conflict(EDIT_CONFLICT);

    const ref = { kind: 'Purchase', id: current._id, no: current.purchaseNo };
    await applyStockChanges(stockIn(current.items, -1), {
      type: 'purchase_delete',
      ref,
      ctx,
    }, session);
    await refreshPurchasePrices(current.items.map((i) => i.product), { source: 'purchase_delete', ref, ctx }, session);
    await adjustCompany(current.company, { purchaseCount: -1, totalPurchased: -current.total, outstanding: -current.balanceDue }, session);
    await audit(ctx, { action: 'purchase.delete', entity: 'Purchase', entityId: current._id, label: current.purchaseNo, summary: 'Deleted; stock removed' }, session);
    return removed;
  });
  invalidateCache(TAGS.PURCHASES, TAGS.STOCK);
  logger.info('Purchase deleted', { purchaseNo: purchase.purchaseNo });
  return purchase;
}

// Payments

export async function addPurchasePayment(id, { amount, mode, reference, date = new Date(), note, requestId }, ctx) {
  const isRecorded = (key) => SupplierPayment.exists({ requestId: key }).then(Boolean);
  if (requestId && (await isRecorded(requestId))) return { purchase: await getPurchase(id), duplicate: true };
  const { duplicate: repeated } = await runOnceInTransaction(requestId, isRecorded, async (session) => {
    const current = await Purchase.findOne({ _id: id }).session(session).lean();
    if (!current) throw ApiError.notFound('Purchase not found');
    if (current.balanceDue <= 0) throw ApiError.badRequest('This purchase is already fully paid.');
    if (amount > current.balanceDue + 0.004) {
      throw ApiError.badRequest(`Only ₹${current.balanceDue} is pending on this purchase.`, [{ field: 'amount', message: 'More than the amount pending' }]);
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
  if (repeated) return { purchase: await getPurchase(id), duplicate: true };
  invalidateCache(TAGS.PURCHASES);
  return { purchase: await getPurchase(id), duplicate: false };
}

/** Voids a supplier payment (entered by mistake). The row stays, marked void, for the record. */
export async function voidPurchasePayment(id, paymentId, { reason }, ctx) {
  await runInTransaction(async (session) => {
    const payment = await SupplierPayment.findOne({ _id: paymentId, purchase: id }).session(session).lean();
    if (!payment) throw ApiError.notFound('Payment not found');
    if (payment.voidedAt) throw ApiError.badRequest('This payment is already void');
    const current = await Purchase.findOne({ _id: id }).session(session).lean();
    if (!current) throw ApiError.notFound('Purchase not found');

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
  invalidateCache(TAGS.PURCHASES);
  return getPurchase(id);
}
