import { z } from 'zod';
import { PAYMENT_MODES } from '../../constants/index.js';
import {
  gstin,
  optionalDate,
  optionalString,
  paginationQuery,
  pastDate,
  paymentMode,
  positiveMoney,
  requestId,
  requiredString,
  validRange,
} from '../../utils/validators.js';

export const companySchema = z.object({
  name: requiredString('Company name', 120, 2),
  gstin,
  notes: optionalString(300),
});

// Edit: notes left out keep what is saved (the panel's form has no notes field).
export const updateCompanySchema = companySchema.extend({
  notes: z.string().trim().max(300).optional(),
});

export const listCompaniesQuery = z.object({
  ...paginationQuery,
  sort: z.enum(['name', 'createdAt', 'lastPurchaseAt', 'outstanding', 'totalPurchased']).default('name'),
  order: z.enum(['asc', 'desc']).default('asc'),
  filter: z.enum(['all', 'due']).default('all'),
});

export const optionsQuery = z.object({ search: paginationQuery.search });

const allOr = (values) => z.preprocess((v) => (v === '' ? undefined : v), z.enum(['all', ...values]).default('all'));

export const ledgerQuery = z
  .object({
    page: paginationQuery.page,
    limit: paginationQuery.limit,
    search: paginationQuery.search,
    mode: allOr(PAYMENT_MODES),
    status: allOr(['active', 'void']),
    from: optionalDate,
    to: optionalDate,
  })
  .refine(...validRange);

export const companyPaymentSchema = z.object({
  amount: positiveMoney('Amount'),
  mode: paymentMode,
  reference: optionalString(80),
  date: pastDate('Payment date').optional(),
  note: optionalString(300),
  requestId,
});
