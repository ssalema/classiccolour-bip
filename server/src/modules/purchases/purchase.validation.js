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
  positiveMoney,
  quantity,
  requestId,
  requiredString,
  validRange,
  versionField,
} from '../../utils/validators.js';

const item = z.object({
  _id: optionalObjectId,
  product: objectId,
  qty: quantity('Qty'),
  rate: money('Rate'),
});

const items = z.array(item).min(1, 'Add at least one product').max(100, 'Too many rows');

const invoiceNo = optionalString(60);

export const createPurchaseSchema = z.object({
  company: objectId,
  invoiceNo,
  date: pastDate('Purchase date'),
  items,
  notes: optionalString(300),
  payment: z
    .object({
      amount: money('Amount paid').default(0),
      mode: paymentMode.default('cash'),
      reference: optionalString(80),
    })
    .default({ amount: 0, mode: 'cash', reference: '' }),
  requestId,
});

// Supplier and purchase number are fixed once saved.
export const updatePurchaseSchema = z.object({
  invoiceNo,
  date: pastDate('Purchase date'),
  items,
  notes: optionalString(300),
  updatedAt: versionField,
});

export const listPurchasesQuery = z
  .object({
    ...paginationQuery,
    sort: z.enum(['date', 'purchaseNo', 'total', 'balanceDue', 'companyName']).default('date'),
    status: z.preprocess((v) => (v === '' ? undefined : v), z.enum(['paid', 'partial', 'unpaid', 'cancelled']).optional()),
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

export const cancelPurchaseSchema = z.object({ reason: requiredString('Reason', 300, 3) });
