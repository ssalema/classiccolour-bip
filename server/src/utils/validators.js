import mongoose from 'mongoose';
import { z } from 'zod';
import { MAX_AMOUNT, MAX_QTY, PAGINATION, PAYMENT_MODES } from '../constants/index.js';

const emptyToUndefined = (v) => (v === '' || v === null ? undefined : v);

export const objectId = z
  .string()
  .refine((v) => mongoose.isValidObjectId(v) && /^[a-f\d]{24}$/i.test(v), 'Invalid id');

export const optionalObjectId = z.preprocess(emptyToUndefined, objectId.optional());

export const idParamSchema = z.object({ id: objectId });

export const paginationQuery = {
  page: z.coerce.number().int().min(1).default(PAGINATION.DEFAULT_PAGE),
  limit: z.coerce.number().int().min(1).max(PAGINATION.MAX_LIMIT).default(PAGINATION.DEFAULT_LIMIT),
  search: z.preprocess(emptyToUndefined, z.string().trim().max(100).optional()),
  order: z.enum(['asc', 'desc']).default('desc'),
};

export const optionalDate = z.preprocess(emptyToUndefined, z.coerce.date().optional());

/** Required date that may not be in the future (one day of slack for timezone differences). */
export const pastDate = (label = 'Date') =>
  z
    .preprocess((v) => (v === null || v === '' ? undefined : v), z.coerce.date({ error: `Enter a valid ${label.toLowerCase()}` }))
    .refine((d) => d.getTime() <= Date.now() + 24 * 60 * 60 * 1000, `${label} cannot be in the future`);

export const optionalString = (max) => z.preprocess((v) => v ?? '', z.string().trim().max(max));

export const requiredString = (label, max, min = 1) =>
  z
    .string({ error: `${label} is required` })
    .trim()
    .min(min, min === 1 ? `${label} is required` : `${label} must be at least ${min} characters`)
    .max(max, `${label} is too long`);

/** Normalises "+91 98765 43210" / "098765 43210" to the 10 local digits. */
export const toLocalPhone = (value = '') => {
  const digits = String(value).replace(/\D/g, '');
  if (digits.length > 10 && digits.startsWith('91')) return digits.slice(-10);
  if (digits.length === 11 && digits.startsWith('0')) return digits.slice(1);
  return digits;
};

/** Indian contact number (customers are reached on their contact numbers). */
export const requiredContact = z.preprocess(
  (v) => toLocalPhone(v ?? ''),
  z.string().regex(/^[6-9]\d{9}$/, 'Enter a valid 10-digit contact number'),
);

export const optionalContact = z.preprocess(
  (v) => toLocalPhone(v ?? ''),
  z.string().refine((v) => v === '' || /^[6-9]\d{9}$/.test(v), 'Enter a valid 10-digit contact number'),
);

/** Optional 10-digit number, mobile or landline with STD code. */
export const phoneNumber = z.preprocess(
  (v) => toLocalPhone(v ?? ''),
  z.string().refine((v) => v === '' || /^\d{10}$/.test(v), 'Enter a valid 10-digit phone number'),
);

export const optionalEmail = z.preprocess(
  (v) => (typeof v === 'string' ? v.trim() : (v ?? '')),
  z.union([z.literal(''), z.string().trim().toLowerCase().max(120).email('Enter a valid email address')]),
);

/** Display-only GSTIN: 15 characters in the standard pattern, or blank. */
export const gstin = z.preprocess(
  (v) => (typeof v === 'string' ? v.trim().toUpperCase() : (v ?? '')),
  z
    .string()
    .refine(
      (v) => v === '' || /^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(v),
      'Enter a valid 15-character GSTIN',
    ),
);

export const money = (label, { min = 0 } = {}) =>
  z.coerce
    .number({ error: `${label} must be a number` })
    .min(min, min === 0 ? `${label} cannot be negative` : `${label} must be at least ${min}`)
    .max(MAX_AMOUNT, `${label} is too large`)
    .transform((v) => Math.round(v * 100) / 100);

export const positiveMoney = (label) => money(label).refine((v) => v > 0, `${label} must be greater than 0`);

export const quantity = (label = 'Qty') =>
  z.coerce
    .number({ error: `${label} must be a number` })
    .gt(0, `${label} must be greater than 0`)
    .max(MAX_QTY, `${label} is too large`)
    .transform((v) => Math.round(v * 1000) / 1000);

export const percent = (label = 'Discount') =>
  z.coerce
    .number({ error: `${label} must be a number` })
    .min(0, `${label} cannot be negative`)
    .max(100, `${label} cannot be more than 100%`)
    .transform((v) => Math.round(v * 100) / 100);

export const paymentMode = z.enum(PAYMENT_MODES, { error: 'Choose a payment method' });

/** Idempotency key: the same key on a retried request returns the record already created. */
export const requestId = z.uuid('Invalid request id').optional();

/** Version (`updatedAt`) the editor loaded, for the optimistic concurrency check. */
export const versionField = z.preprocess(
  (v) => (v === null || v === '' ? undefined : v),
  z.coerce.date({ error: 'Invalid version' }).optional(),
);

export const validRange = [
  (q) => !q.from || !q.to || q.from <= q.to,
  { path: ['to'], message: '"To" date must be after "From" date' },
];
