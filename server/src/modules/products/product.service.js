import { Product, stockLevelExpr } from '../../models/Product.js';
import { StockMovement } from '../../models/StockMovement.js';
import { PriceHistory } from '../../models/PriceHistory.js';
import { Bill } from '../../models/Bill.js';
import { Purchase } from '../../models/Purchase.js';
import { env } from '../../config/env.js';
import { STOCK_LEVEL } from '../../constants/index.js';
import { ApiError } from '../../utils/ApiError.js';
import { roundQty } from '../../utils/money.js';
import { buildPaginationMeta, searchWords, sortSpec, wordPrefixFilter } from '../../utils/query.js';
import { assertStorageEnabled, destroyImage, uploadImage } from '../../utils/cloudinaryAssets.js';
import { runInTransaction, runOnceInTransaction, isDuplicateKey } from '../../services/transaction.js';
import { applyStockChanges, assertQtyFitsUnit, formatQty } from '../../services/inventory.js';
import { audit, createdByFields } from '../../services/audit.js';
import { cached, invalidateCache, TAGS } from '../../services/cache.js';

const LIST_FIELDS = 'name unit stock stockLevel lowStockThreshold purchasePrice sellingPrice image isActive lastPurchaseAt createdAt updatedAt';

const nameTaken = () => ApiError.conflict('A product with this name already exists', [{ field: 'name', message: 'Name already in use' }]);

function searchFilter(search) {
  if (!search) return {};
  return wordPrefixFilter('nameWords', search) ?? { _id: null };
}

export async function listProducts({ page, limit, search, sort, order, stock, unit, status }) {
  const query = { ...searchFilter(search) };
  if (status !== 'all') query.isActive = status === 'active';
  if (stock === 'alert') query.stockLevel = { $in: [STOCK_LEVEL.LOW, STOCK_LEVEL.OUT] };
  else if (stock !== 'all') query.stockLevel = stock;
  if (unit) query.unit = unit;

  let finder = Product.find(query);
  finder = sort === 'name'
    ? finder.collation({ locale: 'en', strength: 2 }).sort({ name: order === 'asc' ? 1 : -1, _id: 1 })
    : finder.sort(sortSpec(sort, order));

  const [rows, total, summary] = await Promise.all([
    finder.skip((page - 1) * limit).limit(limit).select(LIST_FIELDS).lean(),
    Product.countDocuments(query),
    stockTotals(),
  ]);
  const meta = buildPaginationMeta({ page, limit, total });
  meta.summary = summary;
  return { data: rows, meta };
}

/** Counts and stock value of active products; cached until stock, prices or the catalogue change. */
function stockTotals() {
  return cached('products:totals', async () => {
    const [c = {}] = await Product.aggregate([
      { $match: { isActive: true } },
      {
        $group: {
          _id: null,
          total: { $sum: 1 },
          low: { $sum: { $cond: [{ $eq: ['$stockLevel', STOCK_LEVEL.LOW] }, 1, 0] } },
          out: { $sum: { $cond: [{ $eq: ['$stockLevel', STOCK_LEVEL.OUT] }, 1, 0] } },
          stockValue: { $sum: { $multiply: [{ $max: ['$stock', 0] }, '$purchasePrice'] } },
        },
      },
    ]);
    return { active: c.total ?? 0, low: c.low ?? 0, out: c.out ?? 0, stockValue: Math.round((c.stockValue ?? 0) * 100) / 100 };
  }, [TAGS.STOCK]);
}

/** Product picker for bills and purchases. */
export function productOptions({ search, includeInactive }) {
  const query = { ...searchFilter(search) };
  if (!includeInactive) query.isActive = true;
  return Product.find(query)
    .collation({ locale: 'en', strength: 2 })
    .sort({ name: 1 })
    .limit(15)
    .select('name unit stock stockLevel purchasePrice sellingPrice image.url isActive')
    .lean();
}

export async function getProduct(id) {
  const product = await Product.findById(id).select(LIST_FIELDS + ' createdByName').lean();
  if (!product) throw ApiError.notFound('Product not found');
  return product;
}

export async function createProduct({ openingStock, ...body }, ctx) {
  assertQtyFitsUnit(openingStock, body.unit, 'Opening stock');
  if (await Product.exists({ name: body.name }).collation({ locale: 'en', strength: 2 })) throw nameTaken();

  try {
    const product = await runInTransaction(async (session) => {
      const [doc] = await Product.create([{ ...body, stock: 0, ...createdByFields(ctx) }], { session });
      if (openingStock > 0) {
        await applyStockChanges(
          [{ product: doc._id, qty: openingStock, unitCost: body.purchasePrice || null }],
          { type: 'opening', note: 'Opening stock', ctx },
          session,
        );
      }
      const history = [
        body.purchasePrice > 0 && { field: 'purchasePrice', to: body.purchasePrice },
        body.sellingPrice > 0 && { field: 'sellingPrice', to: body.sellingPrice },
      ].filter(Boolean);
      if (history.length) {
        await PriceHistory.insertMany(
          history.map((h) => ({ ...h, product: doc._id, from: 0, source: 'manual', by: ctx.user?.id, byName: ctx.user?.name ?? '' })),
          { session },
        );
      }
      await audit(ctx, { action: 'product.create', entity: 'Product', entityId: doc._id, label: doc.name, summary: openingStock ? `Opening stock ${formatQty(openingStock, doc.unit)}` : '' }, session);
      return doc._id;
    });
    invalidateCache(TAGS.STOCK);
    return getProduct(product);
  } catch (err) {
    if (isDuplicateKey(err, 'name')) throw nameTaken();
    throw err;
  }
}

/**
 * Edits catalogue fields, never stock. Stock level is recomputed from live stock in the same update,
 * so a sale saved at the same moment is not overwritten.
 */
export async function updateProduct(id, body, ctx) {
  const current = await Product.findById(id).lean();
  if (!current) throw ApiError.notFound('Product not found');

  if (body.unit && body.unit !== current.unit) {
    const used = await StockMovement.exists({ product: id });
    if (used) throw ApiError.badRequest('The unit cannot be changed once the product has stock history.', [{ field: 'unit', message: 'Unit is locked' }]);
  }
  if (body.name !== current.name && (await Product.exists({ name: body.name, _id: { $ne: id } }).collation({ locale: 'en', strength: 2 }))) {
    throw nameTaken();
  }

  const fields = ['name', 'unit', 'lowStockThreshold', 'purchasePrice', 'sellingPrice', 'isActive'];
  const set = {};
  const changes = [];
  for (const f of fields) {
    if (body[f] === undefined || body[f] === current[f]) continue;
    set[f] = body[f];
    changes.push(f);
  }
  if (!changes.length) return { product: await getProduct(id), changed: false };

  if (set.name) set.nameWords = searchWords(set.name);

  try {
    await runInTransaction(async (session) => {
      await Product.updateOne({ _id: id }, [{ $set: set }, { $set: { stockLevel: stockLevelExpr } }], { session, updatePipeline: true });
      const priceRows = ['purchasePrice', 'sellingPrice']
        .filter((f) => set[f] !== undefined)
        .map((f) => ({ product: id, field: f, from: current[f], to: set[f], source: 'manual', by: ctx.user?.id, byName: ctx.user?.name ?? '' }));
      if (priceRows.length) await PriceHistory.insertMany(priceRows, { session });
      await audit(ctx, {
        action: 'product.update',
        entity: 'Product',
        entityId: id,
        label: set.name ?? current.name,
        summary: changes.map((f) => `${f}: ${current[f]} → ${set[f]}`).join(', '),
      }, session);
    });
  } catch (err) {
    if (isDuplicateKey(err, 'name')) throw nameTaken();
    throw err;
  }
  invalidateCache(TAGS.STOCK);
  return { product: await getProduct(id), changed: true };
}

/** Deletes a product never used on a bill or purchase. Used products must be deactivated instead. */
export async function deleteProduct(id, ctx) {
  const product = await Product.findById(id).lean();
  if (!product) throw ApiError.notFound('Product not found');
  await runInTransaction(async (session) => {
    // Checked inside the transaction so a bill or purchase saved meanwhile conflicts and the retry refuses.
    // Sequential: one transaction session cannot run two operations at once.
    const onBill = await Bill.exists({ 'items.product': id }).session(session);
    const onPurchase = !onBill && (await Purchase.exists({ 'items.product': id }).session(session));
    if (onBill || onPurchase) {
      throw ApiError.conflict('This product is used on bills or purchases, so it cannot be deleted. Mark it inactive instead.');
    }
    const { deletedCount } = await Product.deleteOne({ _id: id }, { session });
    if (!deletedCount) throw ApiError.notFound('Product not found');
    await StockMovement.deleteMany({ product: id }, { session });
    await PriceHistory.deleteMany({ product: id }, { session });
    await audit(ctx, { action: 'product.delete', entity: 'Product', entityId: id, label: product.name }, session);
  });
  await destroyImage(product.image?.publicId);
  invalidateCache(TAGS.STOCK);
  return product;
}

export async function uploadProductImage(id, file, ctx) {
  assertStorageEnabled();
  if (!(await Product.exists({ _id: id }))) throw ApiError.notFound('Product not found');
  const result = await uploadImage(file.buffer, {
    folder: `${env.CLOUDINARY_FOLDER}/products`,
    transformation: [{ width: 800, height: 800, crop: 'limit' }, { quality: 'auto', fetch_format: 'webp' }],
  });
  // Atomic swap: the file removed is the one actually replaced.
  const before = await Product.findOneAndUpdate(
    { _id: id },
    { $set: { image: { url: result.secure_url, publicId: result.public_id } } },
    { returnDocument: 'before' },
  ).lean();
  if (!before) {
    await destroyImage(result.public_id);
    throw ApiError.notFound('Product not found');
  }
  await destroyImage(before.image?.publicId);
  invalidateCache(TAGS.STOCK);
  await audit(ctx, { action: 'product.image', entity: 'Product', entityId: id, label: before.name, summary: 'Image updated' });
  return getProduct(id);
}

export async function removeProductImage(id, ctx) {
  const before = await Product.findOneAndUpdate({ _id: id }, { $set: { image: { url: '', publicId: '' } } }, { returnDocument: 'before' }).lean();
  if (!before) throw ApiError.notFound('Product not found');
  await destroyImage(before.image?.publicId);
  invalidateCache(TAGS.STOCK);
  await audit(ctx, { action: 'product.image', entity: 'Product', entityId: id, label: before.name, summary: 'Image removed' });
  return getProduct(id);
}

const adjustmentRecorded = async (requestId) => Boolean(requestId && (await StockMovement.exists({ requestId })));

/**
 * Manual stock correction (damage, count difference, opening balance fix). Always needs a reason.
 * `requestId` stops a retried request from applying the quantity twice.
 */
export async function adjustStock(id, { mode, qty, reason, requestId }, ctx) {
  if (await adjustmentRecorded(requestId)) return { product: await getProduct(id), duplicate: true };
  const { duplicate, result } = await runOnceInTransaction(requestId, adjustmentRecorded, async (session) => {
    const product = await Product.findById(id).select('name unit stock').session(session).lean();
    if (!product) throw ApiError.notFound('Product not found');
    assertQtyFitsUnit(qty, product.unit, 'Quantity');

    let delta = qty;
    if (mode === 'remove') delta = -qty;
    if (mode === 'set') delta = roundQty(qty - product.stock);
    if (Math.abs(delta) < 0.0005) throw ApiError.badRequest(`Stock is already ${formatQty(product.stock, product.unit)}.`);

    const updated = await applyStockChanges(
      [{ product: id, qty: delta }],
      { type: 'adjustment', note: reason, ctx, requestId },
      session,
    );
    const after = updated.get(String(id));
    await audit(ctx, {
      action: 'stock.adjust',
      entity: 'Product',
      entityId: id,
      label: product.name,
      summary: `${delta > 0 ? '+' : ''}${formatQty(delta, product.unit)} → ${formatQty(after.stock, product.unit)} · ${reason}`,
    }, session);
    return { delta };
  });
  if (duplicate) return { product: await getProduct(id), duplicate: true };
  invalidateCache(TAGS.STOCK);
  return { product: await getProduct(id), ...result };
}

export async function listMovements(productId, { page, limit }) {
  const filter = { product: productId };
  const [rows, total] = await Promise.all([
    StockMovement.find(filter).sort({ createdAt: -1, _id: -1 }).skip((page - 1) * limit).limit(limit).lean(),
    StockMovement.countDocuments(filter),
  ]);
  return { data: rows, meta: buildPaginationMeta({ page, limit, total }) };
}

export async function listPriceHistory(productId, { page, limit }) {
  const filter = { product: productId };
  const [rows, total] = await Promise.all([
    PriceHistory.find(filter).sort({ createdAt: -1, _id: -1 }).skip((page - 1) * limit).limit(limit).lean(),
    PriceHistory.countDocuments(filter),
  ]);
  return { data: rows, meta: buildPaginationMeta({ page, limit, total }) };
}

/** Low and out-of-stock active products, most urgent first. Used by both dashboards. */
export function lowStockProducts(limit = 8) {
  return Product.find({ isActive: true, stockLevel: { $in: [STOCK_LEVEL.LOW, STOCK_LEVEL.OUT] } })
    .sort({ stock: 1, name: 1 })
    .limit(limit)
    .select('name unit stock stockLevel lowStockThreshold image.url')
    .lean();
}
