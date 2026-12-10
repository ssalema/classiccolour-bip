import { z } from 'zod';
import { PAYMENT_MODES, PAYMENT_STATUS } from '../../constants/index.js';
import {
  money,
  requiredContact,
  objectId,
  optionalDate,
  optionalContact,
  optionalObjectId,
  optionalString,
  paginationQuery,
  pastDate,
  paymentMode,
  percent,
  quantity,
  requestId,
  requiredString,
  validRange,
  versionField,
} from '../../utils/validators.js';

const itemSchema = z.object({
  // Id of the saved row this edits; absent for a new row.
  _id: optionalObjectId,
  // Optional: a row without a product is free text and does not touch stock.
  product: optionalObjectId,
  description: requiredString('Description', 200),
  shadeNo: optionalString(40),
  qty: quantity('Qty'),
  rate: money('Rate'),
  discountPercent: percent('Discount').default(0),
});

const itemsSchema = z.array(itemSchema).min(1, 'Add at least one item').max(100, 'A bill can have at most 100 items');

const deliverySchema = z
  .object({
    name: optionalString(80),
    phone: optionalContact,
  })
  .default({ name: '', phone: '' });

const customerSchema = z.object({
  phone: requiredContact,
  name: requiredString('Customer name', 120),
  address: optionalString(300),
});

const paymentSchema = z
  .object({
    // Money received at the counter now. More than the bill's due goes to the customer's advance.
    amount: money('Amount received').default(0),
    mode: z.preprocess((v) => (v === '' || v === null ? undefined : v), paymentMode.optional()),
    // Use the customer's advance balance first.
    useAdvance: z.boolean().default(true),
  })
  .refine((p) => p.amount === 0 || Boolean(p.mode), { path: ['mode'], message: 'Choose a payment method' })
  .default({ amount: 0, useAdvance: true });

// Total GST rate, charged as half CGST and half SGST on the amount after discounts.
const gstSchema = z
  .object({
    enabled: z.boolean().default(false),
    percent: percent('GST').default(0),
  })
  .refine((g) => !g.enabled || g.percent > 0, { path: ['percent'], message: 'Enter the GST %' });

// Round the total to whole rupees: down drops the paise, up goes to the next rupee.
const roundOffSchema = z.enum(['none', 'down', 'up']);

export const createBillSchema = z.object({
  date: pastDate('Bill date'),
  customer: customerSchema,
  siteAddress: optionalString(300),
  deliveryPerson: deliverySchema,
  items: itemsSchema,
  extraDiscount: money('Extra discount').default(0),
  gst: gstSchema.default({ enabled: false, percent: 0 }),
  roundOff: roundOffSchema.default('none'),
  notes: optionalString(300),
  payment: paymentSchema,
  requestId,
});

/** Number, date and customer are fixed once saved; the customer's name and the site address on the bill can be corrected. */
export const updateBillSchema = z.object({
  customerName: requiredString('Customer name', 120),
  // Left out: the bill keeps the customer address it was saved with.
  customerAddress: optionalString(300).optional(),
  siteAddress: optionalString(300),
  deliveryPerson: deliverySchema,
  items: itemsSchema,
  extraDiscount: money('Extra discount').default(0),
  // Left out: the bill keeps the GST it was saved with.
  gst: gstSchema.optional(),
  // Left out: the bill keeps rounding the way it was saved.
  roundOff: roundOffSchema.optional(),
  notes: optionalString(300),
  // Money received while editing; settled after the edit like "Record payment". Optional.
  payment: z
    .object({
      amount: money('Amount received').default(0),
      mode: z.preprocess((v) => (v === '' || v === null ? undefined : v), paymentMode.optional()),
      useAdvance: z.boolean().default(false),
    })
    .refine((p) => p.amount === 0 || Boolean(p.mode), { path: ['mode'], message: 'Choose a payment method' })
    .optional(),
  updatedAt: versionField,
  requestId,
});

export const billPaymentSchema = z
  .object({
    amount: money('Amount').default(0),
    mode: z.preprocess((v) => (v === '' || v === null ? undefined : v), paymentMode.optional()),
    useAdvance: z.boolean().default(false),
    date: pastDate('Payment date').optional(),
    note: optionalString(300),
    requestId,
  })
  .refine((p) => p.amount === 0 || Boolean(p.mode), { path: ['mode'], message: 'Choose a payment method' })
  .refine((p) => p.amount > 0 || p.useAdvance, { path: ['amount'], message: 'Enter the amount received' });

const filterFields = {
  search: paginationQuery.search,
  from: optionalDate,
  to: optionalDate,
  customer: optionalObjectId,
  status: z.preprocess(
    (v) => (v === '' || v === 'all' ? undefined : v),
    z.enum(Object.values(PAYMENT_STATUS), { error: 'Invalid status' }).optional(),
  ),
};

export const listBillsQuery = z
  .object({
    ...paginationQuery,
    ...filterFields,
    sort: z.enum(['date', 'billNo', 'total', 'balanceDue', 'customerName']).default('date'),
    summary: z.enum(['true', 'false']).default('true').transform((v) => v === 'true'),
  })
  .refine(...validRange);

export const billSummaryQuery = z.object(filterFields).refine(...validRange);

export const nextNumberQuery = z.object({ date: optionalDate });

export const deliveryPersonsQuery = z.object({ search: paginationQuery.search });

export const billIdParam = z.object({ id: objectId });

/**
 * What happens to money paid on a bill being deleted: credited to advance, refunded, or retained
 * (the sale stands and its payments stay exactly as they were).
 */
export const deleteBillSchema = z
  .object({
    refundTo: z.enum(['advance', 'cash', 'retain']).default('advance'),
    refundMode: z.enum(PAYMENT_MODES).default('cash'),
  })
  .default({ refundTo: 'advance', refundMode: 'cash' });

export const listTrashQuery = z.object({
  page: paginationQuery.page,
  limit: paginationQuery.limit,
  search: paginationQuery.search,
});

/** Ids for a bulk restore / permanent delete from the recycle bin. */
export const bulkIdsSchema = z.object({
  ids: z.array(objectId).min(1, 'Select at least one bill').max(100, 'Select at most 100 bills at a time'),
});
