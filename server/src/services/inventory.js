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
export function netByProduct(changes) {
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

/**
 * Applies stock changes atomically, one conditional pipeline update per product:
 * a decrease only matches while enough stock is left, so two counters can never oversell.
 * Writes one stock movement per product with the balance after the change.
 *
 * changes: [{ product, qty (signed), unitCost? }]
 * meta:    { type, ref: { kind, id, no }, note, ctx, allowNegative }
 * Returns the updated products keyed by id.
 */
export async function applyStockChanges(changes, { type, ref = {}, note = '', ctx, allowNegative = false }, session) {
  const net = netByProduct(changes);
  const updated = new Map();
  const movements = [];

  for (const { product, qty, unitCost } of net) {
    const filter = { _id: product };
    if (qty < 0 && !allowNegative) filter.stock = { $gte: -qty - EPSILON };

    const doc = await Product.findOneAndUpdate(
      filter,
      [
        { $set: { stock: { $round: [{ $add: ['$stock', qty] }, 3] } } },
        { $set: { stockLevel: stockLevelExpr } },
      ],
      { returnDocument: 'after', session, updatePipeline: true, projection: { name: 1, unit: 1, stock: 1, stockLevel: 1 } },
    ).lean();

    if (!doc) {
      const existing = await Product.findById(product).select('name unit stock').session(session).lean();
      if (!existing) throw ApiError.badRequest('A product on this document no longer exists');
      throw ApiError.conflict(
        `Not enough stock for "${existing.name}": ${formatQty(existing.stock, existing.unit)} available, ${formatQty(-qty, existing.unit)} needed.`,
        [{ field: 'items', message: `Not enough stock for ${existing.name}` }],
      );
    }

    updated.set(String(product), doc);
    movements.push({
      product,
      type,
      qty,
      balanceAfter: doc.stock,
      unitCost: unitCost ?? null,
      ref: { kind: ref.kind ?? null, id: ref.id ?? null, no: ref.no ?? '' },
      note,
      by: ctx?.user?.id ?? null,
      byName: ctx?.user?.name ?? '',
    });
  }

  if (movements.length) await StockMovement.insertMany(movements, { session });
  return updated;
}

/**
 * Loads the products referenced by `items` (active or not) and checks each row's unit rules.
 * Returns a Map id → product.
 */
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
