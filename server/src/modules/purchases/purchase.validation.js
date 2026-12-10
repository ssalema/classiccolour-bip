import { z } from 'zod';
import {
  idParamSchema,
  money,
  objectId,
  optionalDate,
  optionalObjectId,
  optionalString,
  paginationQuery,
  pastDate,
  paymentMode,
  percent,
  positiveMoney,
  quantity,
  requestId,
  requiredString,
  validRange,
  versionField,
} from '../../utils/validators.js';

// A row names a saved product, or just a name: a product that doesn't exist yet is created on save.
const item = z
  .object({
    _id: optionalObjectId,
    product: optionalObjectId,
    productName: optionalString(150),
    qty: quantity('Qty'),
    rate: money('Rate'),
    // Kept so older purchases still save; the editor now sends a rupee discount instead.
    discountPercent: percent('Discount').default(0),
    // Rupees off the whole row (not per unit).
    discountAmount: money('Discount').default(0),
    // This row's GST rate, charged as half CGST and half SGST. Ignored when the purchase has GST off.
    gstPercent: percent('GST').default(0),
  })
  .refine((r) => r.product || r.productName, { path: ['product'], message: 'Choose or type a product' })
  .refine((r) => r.discountAmount <= r.qty * r.rate * (1 - r.discountPercent / 100) + 0.005, {
    path: ['discountAmount'],
    message: 'Discount cannot be more than the row amount',
  });

const items = z.array(item).min(1, 'Add at least one product').max(100, 'Too many rows');

// GST is charged per row (each row's gstPercent); here it is only switched on or off.
const gst = z.object({ enabled: z.boolean().default(false) }).default({ enabled: false });

/** A GST purchase needs a GST % on every row. */
function rowsHaveGst(body, ctx) {
  if (!body.gst?.enabled) return;
  body.items.forEach((row, index) => {
    if (!(row.gstPercent > 0)) ctx.addIssue({ code: 'custom', path: ['items', index, 'gstPercent'], message: 'Choose the GST %' });
  });
}

const invoiceNo = optionalString(60);

// Round the total to whole rupees: down drops the paise, up goes to the next rupee.
const roundOff = z.enum(['none', 'down', 'up']).default('none');

// Money paid to the supplier as the purchase is saved (0 = pay later).
const paymentAtSave = z
  .object({
    amount: money('Amount paid').default(0),
    mode: paymentMode.default('cash'),
    reference: optionalString(80),
  })
  .default({ amount: 0, mode: 'cash', reference: '' });

export const createPurchaseSchema = z.object({
  company: objectId,
  invoiceNo,
  date: pastDate('Purchase date'),
  items,
  gst,
  roundOff,
  notes: optionalString(300),
  payment: paymentAtSave,
  requestId,
}).superRefine(rowsHaveGst);

// Supplier and purchase number are fixed once saved.
export const updatePurchaseSchema = z.object({
  invoiceNo,
  date: pastDate('Purchase date'),
  items,
  gst,
  roundOff,
  notes: optionalString(300),
  // Money paid while editing: added on top of what is already paid.
  payment: paymentAtSave,
  updatedAt: versionField,
  requestId,
}).superRefine(rowsHaveGst);

export const listPurchasesQuery = z
  .object({
    ...paginationQuery,
    sort: z.enum(['date', 'purchaseNo', 'total', 'balanceDue', 'companyName']).default('date'),
    status: z.preprocess((v) => (v === '' ? undefined : v), z.enum(['paid', 'partial', 'unpaid']).optional()),
    company: optionalObjectId,
    product: optionalObjectId,
    from: optionalDate,
    to: optionalDate,
    summary: z.preprocess((v) => v === 'true' || v === true, z.boolean()).default(false),
  })
  .refine(...validRange);

export const purchasePaymentSchema = z.object({
  amount: positiveMoney('Amount'),
  mode: paymentMode,
  reference: optionalString(80),
  date: pastDate('Payment date').optional(),
  note: optionalString(300),
  requestId,
});

export const voidPaymentParams = idParamSchema.extend({ paymentId: objectId });

export const voidPaymentSchema = z.object({ reason: requiredString('Reason', 300, 3) });

