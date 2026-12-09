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

export const historyQuery = z.object({ page: paginationQuery.page, limit: paginationQuery.limit });

