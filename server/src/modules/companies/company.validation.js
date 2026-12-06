import { z } from 'zod';
import {
  gstin,
  optionalEmail,
  optionalString,
  paginationQuery,
  pastDate,
  paymentMode,
  phoneNumber,
  positiveMoney,
  requestId,
  requiredString,
} from '../../utils/validators.js';

export const companySchema = z.object({
  name: requiredString('Company name', 120, 2),
  contactPerson: optionalString(80),
  phone: phoneNumber,
  email: optionalEmail,
  address: optionalString(300),
  gstin,
  notes: optionalString(300),
});

export const listCompaniesQuery = z.object({
  ...paginationQuery,
  sort: z.enum(['name', 'createdAt', 'lastPurchaseAt', 'outstanding', 'totalPurchased']).default('name'),
  order: z.enum(['asc', 'desc']).default('asc'),
  filter: z.enum(['all', 'due']).default('all'),
});

export const optionsQuery = z.object({ search: paginationQuery.search });

export const ledgerQuery = z.object({ page: paginationQuery.page, limit: paginationQuery.limit });

export const companyPaymentSchema = z.object({
  amount: positiveMoney('Amount'),
  mode: paymentMode,
  reference: optionalString(80),
  date: pastDate('Payment date').optional(),
  note: optionalString(300),
  requestId,
});
