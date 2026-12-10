import { z } from 'zod';
import { MAX_QTY } from '../../constants/index.js';
import { money, paginationQuery, percent, requestId, requiredString } from '../../utils/validators.js';

const threshold = z.coerce
  .number({ error: 'Low-stock level must be a number' })
  .int('Low-stock level must be a whole number')
  .min(0, 'Low-stock level cannot be negative')
  .max(MAX_QTY, 'Low-stock level is too large');

const openingStock = z.coerce
  .number({ error: 'Opening stock must be a number' })
  .int('Opening stock must be a whole number')
  .min(0, 'Opening stock cannot be negative')
  .max(MAX_QTY, 'Opening stock is too large');

const productFields = {
  name: requiredString('Product name', 150),
  lowStockThreshold: threshold.optional(),
  purchasePrice: money('Purchase price').default(0),
  sellingPrice: money('Selling price').default(0),
  // GST % filled into GST purchases; 0 = not set.
  gstPercent: percent('GST').default(0),
  isActive: z.boolean().default(true),
};

export const createProductSchema = z.object({ ...productFields, openingStock: openingStock.default(0) });

// Stock is never edited here: it changes through purchases, bills and stock adjustments.
// Every field is optional: only what is sent changes (no defaults that would reset prices).
export const updateProductSchema = z.object({
  name: productFields.name.optional(),
  lowStockThreshold: threshold.optional(),
  purchasePrice: money('Purchase price').optional(),
  sellingPrice: money('Selling price').optional(),
  gstPercent: percent('GST').optional(),
  isActive: z.boolean().optional(),
});

export const listProductsQuery = z.object({
  ...paginationQuery,
  sort: z.enum(['name', 'stock', 'sellingPrice', 'purchasePrice', 'createdAt', 'updatedAt']).default('name'),
  order: z.enum(['asc', 'desc']).default('asc'),
  stock: z.enum(['all', 'ok', 'low', 'out', 'alert']).default('all'),
  // The client drops "all" params, so "all" must be the default here.
  status: z.enum(['active', 'inactive', 'all']).default('all'),
});

export const optionsQuery = z.object({
  search: paginationQuery.search,
  includeInactive: z.preprocess((v) => v === 'true' || v === true, z.boolean()).default(false),
});

export const adjustStockSchema = z
  .object({
    mode: z.enum(['add', 'remove', 'set']),
    qty: z.coerce
      .number({ error: 'Quantity must be a number' })
      .int('Quantity must be a whole number')
      .min(0, 'Quantity cannot be negative')
      .max(MAX_QTY, 'Quantity is too large'),
    reason: requiredString('Reason', 300, 3),
    requestId,
  })
  .refine((v) => v.mode === 'set' || v.qty > 0, { path: ['qty'], message: 'Quantity must be greater than 0' });

/** Most rows one sheet may add; larger catalogues are uploaded in parts. */
export const MAX_BULK_PRODUCTS = 1000;

const bulkLimit = (what) => `Up to ${MAX_BULK_PRODUCTS} products can be ${what} at once`;

// Checks sheet names against the catalogue before anything is saved.
export const bulkPreviewSchema = z.object({
  names: z.array(z.string().trim().min(1).max(150)).min(1, 'Nothing to check').max(MAX_BULK_PRODUCTS, bulkLimit('checked')),
});

// One sheet row: name, opening stock (qty) and selling price (rate).
export const bulkCreateSchema = z.object({
  items: z
    .array(z.object({ name: requiredString('Product name', 150), qty: openingStock.default(0), rate: money('Rate').default(0) }))
    .min(1, 'Nothing to add')
    .max(MAX_BULK_PRODUCTS, bulkLimit('added')),
});

export const historyQuery =z.object({ page: paginationQuery.page, limit: paginationQuery.limit });

