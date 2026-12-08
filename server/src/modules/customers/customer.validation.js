import { z } from 'zod';
import {
  requiredContact,
  gstin,
  money,
  optionalString,
  paginationQuery,
  pastDate,
  paymentMode,
  positiveMoney,
  requestId,
  requiredString,
} from '../../utils/validators.js';
import { LEDGER_MODE, PAYMENT_KIND, PAYMENT_MODES } from '../../constants/index.js';

export const customerSchema = z.object({
  name: requiredString('Customer name', 120),
  phone: requiredContact,
  address: optionalString(300),
  gstin,
  notes: optionalString(300),
});

// Edit: notes left out keep what is saved (the panel's form has no notes field).
export const updateCustomerSchema = customerSchema.extend({
  notes: z.string().trim().max(300).optional(),
});

// The opening balance is set only when adding; later changes go through payments.
export const createCustomerSchema = customerSchema.extend({
  openingBalance: z.preprocess((v) => (v === '' || v === null ? undefined : v), money('Opening balance').default(0)),
});

export const listCustomersQuery = z.object({
  ...paginationQuery,
  sort: z.enum(['name', 'createdAt', 'lastBillAt', 'outstanding', 'advance', 'totalBilled']).default('lastBillAt'),
  filter: z.enum(['all', 'due', 'advance']).default('all'),
});

export const optionsQuery = z.object({ search: paginationQuery.search });

export const lookupQuery = z.object({ phone: requiredContact });

export const ledgerQuery = z.object({
  page: paginationQuery.page,
  limit: paginationQuery.limit,
  search: paginationQuery.search,
  kind: z.enum(['all', ...Object.values(PAYMENT_KIND)]).default('all'),
  mode: z.enum(['all', ...PAYMENT_MODES, ...Object.values(LEDGER_MODE)]).default('all'),
});

export const receivePaymentSchema = z.object({
  amount: positiveMoney('Amount'),
  mode: paymentMode,
  date: pastDate('Payment date').optional(),
  note: optionalString(300),
  // true: settle unpaid bills oldest first, the rest becomes advance. false: all of it is advance.
  applyToBills: z.boolean().default(true),
  requestId,
});

export const refundSchema = z.object({
  amount: positiveMoney('Amount'),
  mode: paymentMode,
  date: pastDate('Refund date').optional(),
  note: optionalString(300),
  requestId,
});
