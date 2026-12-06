import { z } from 'zod';
import {
  requiredContact,
  optionalDate,
  optionalString,
  paginationQuery,
  pastDate,
  paymentMode,
  positiveMoney,
  requestId,
  requiredString,
} from '../../utils/validators.js';

export const customerSchema = z.object({
  name: requiredString('Customer name', 120),
  phone: requiredContact,
  address: optionalString(300),
  notes: optionalString(300),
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
  note: optionalString(300),
  requestId,
});

export const reportQuery = z.object({ from: optionalDate, to: optionalDate });
