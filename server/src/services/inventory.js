import mongoose from 'mongoose';
import { Product, stockLevelExpr } from '../models/Product.js';
import { StockMovement } from '../models/StockMovement.js';
import { UNITS } from '../constants/index.js';
import { ApiError } from '../utils/ApiError.js';
import { roundQty } from '../utils/money.js';

/** Tolerance for comparing rounded decimal quantities. */
const EPSILON = 0.0005;

export const formatQty = (qty, unit) => `${Number(roundQty(qty)).toLocaleString('en-IN', { maximumFractionDigits: 3 })} ${unit}`;

/** Pieces are counted, litres and kilograms may be fractional. */
export function assertQtyFitsUnit(qty, unit, label) {
  if (unit === UNITS.PIECE && !Number.isInteger(roundQty(qty))) {
    throw ApiError.badRequest(`${label}: quantity must be a whole number of pieces`);
  }
}

/** Sums signed quantities per product, dropping products whose changes cancel out. */
function netByProduct(changes) {
  const net = new Map();
  for (const { product, qty, unitCost } of changes) {
    const key = String(product);
    const entry = net.get(key) ?? { product, qty: 0, unitCost: null };
    entry.qty = roundQty(entry.qty + qty);
    if (unitCost !== undefined && unitCost !== null) entry.unitCost = unitCost;
    net.set(key, entry);
  }
  return [...net.values()].filter((e) => Math.abs(e.qty) > EPSILON);
}

const notEnoughStock = (product, needed) =>
  ApiError.conflict(
    `Not enough stock for "${product.name}": ${formatQty(product.stock, product.unit)} available, ${formatQty(needed, product.unit)} needed.`,
    [{ field: 'items', message: `Not enough stock for ${product.name}` }],
  );

const PRODUCT_FIELDS = { name: 1, unit: 1, stock: 1, stockLevel: 1 };

/**
 * Applies signed stock changes atomically and logs one stock movement per product.
 * A decrease only matches while enough stock is left, so two counters can never oversell.
 * Returns the updated products keyed by id.
 */
export async function applyStockChanges(changes, { type, ref = {}, note = '', ctx, allowNegative = false, requestId }, session) {
  const net = netByProduct(changes).map((e) => ({ ...e, id: new mongoose.Types.ObjectId(String(e.product)) }));
  if (!net.length) return new Map();

  // Check first, so a shortage names the product before anything is written.
  const before = new Map(
    (await Product.find({ _id: { $in: net.map((e) => e.id) } }, PRODUCT_FIELDS).session(session).lean()).map((p) => [String(p._id), p]),
  );
  for (const { id, qty } of net) {
    const product = before.get(String(id));
    if (!product) throw ApiError.badRequest('A product on this document no longer exists');
    if (qty < 0 && !allowNegative && product.stock < -qty - EPSILON) throw notEnoughStock(product, -qty);
  }

  const now = new Date();
  const ops = net.map(({ id, qty }) => {
    const filter = { _id: id };
    if (qty < 0 && !allowNegative) filter.stock = { $gte: -qty - EPSILON };
    return {
      updateOne: {
        filter,
        update: [
          { $set: { stock: { $round: [{ $add: ['$stock', qty] }, 3] }, updatedAt: now } },
          { $set: { stockLevel: stockLevelExpr } },
        ],
      },
    };
  });
  const { matchedCount } = await Product.collection.bulkWrite(ops, { session, ordered: true });

  const after = await Product.find({ _id: { $in: net.map((e) => e.id) } }, PRODUCT_FIELDS).session(session).lean();
  const updated = new Map(after.map((p) => [String(p._id), p]));

  if (matchedCount !== ops.length) {
    // Stock moved between the check and the write. Inside a transaction the driver retries the
    // whole save on that write conflict, so this is only reached on a standalone server.
    throw ApiError.conflict('Stock changed while this was being saved. Please check the quantities and try again.', [
      { field: 'items', message: 'Stock changed' },
    ]);
  }

  const movements = net.map(({ product, id, qty, unitCost }) => ({
    product,
    type,
    qty,
    balanceAfter: updated.get(String(id)).stock,
    unitCost: unitCost ?? null,
    ref: { kind: ref.kind ?? null, id: ref.id ?? null, no: ref.no ?? '' },
    note,
    by: ctx?.user?.id ?? null,
    byName: ctx?.user?.name ?? '',
    // Only single-product adjustments carry a key, so it lands on exactly one row.
    ...(requestId ? { requestId } : {}),
  }));
  await StockMovement.insertMany(movements, { session });
  return updated;
}

/** Loads products by id (active or not) and checks unit rules. Returns a Map id → product. */
export async function loadProducts(productIds, session, { activeOnly = false } = {}) {
  const ids = [...new Set(productIds.filter(Boolean).map(String))];
  if (!ids.length) return new Map();
  const filter = { _id: { $in: ids } };
  const docs = await Product.find(filter).select('name unit stock isActive purchasePrice sellingPrice lastPurchaseAt').session(session).lean();
  const map = new Map(docs.map((d) => [String(d._id), d]));
  for (const id of ids) {
    const product = map.get(id);
    if (!product) throw ApiError.badRequest('A selected product no longer exists. Remove it and pick again.');
    if (activeOnly && !product.isActive) throw ApiError.badRequest(`"${product.name}" is inactive. Activate it in Products first.`);
  }
  return map;
}
