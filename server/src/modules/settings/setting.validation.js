import { z } from 'zod';
import { MAX_CONTACT_NUMBERS } from '../../constants/index.js';
import { gstin, optionalEmail, optionalString, phoneNumber } from '../../utils/validators.js';

const billing = z
  .object({
    prefix: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z0-9]{1,6}$/, 'Use 1-6 letters or digits, e.g. CC'),
    sequenceDigits: z.coerce.number().int().min(3, 'At least 3 digits').max(6, 'At most 6 digits'),
    fyStartMonth: z.coerce.number().int().min(1).max(12),
    footerMessage: optionalString(200),
    terms: optionalString(500),
    // Continue numbering from a paper bill book: the next bill this year gets this number (never lowered).
    nextNumber: z.preprocess(
      (v) => (v === '' || v === null ? undefined : v),
      z.coerce.number().int().min(1, 'Must be at least 1').max(999_999).optional(),
    ),
  })
  .partial();

const print = z
  .object({
    showLogo: z.boolean(),
    showTagline: z.boolean(),
    showAddress: z.boolean(),
    showContact: z.boolean(),
    showGstin: z.boolean(),
    showPaymentDetails: z.boolean(),
    showAmountInWords: z.boolean(),
    showSignature: z.boolean(),
    signatureLabel: optionalString(60),
  })
  .partial();

// Partial: the panel sends only the sections and fields that changed.
export const updateSettingsSchema = z
  .object({
    siteName: z.string().trim().min(2, 'Business name must be at least 2 characters').max(120, 'Business name is too long'),
    tagline: optionalString(160),
    // Blank rows are dropped and repeats removed; order is kept as entered.
    contactNumbers: z
      .array(phoneNumber)
      .max(MAX_CONTACT_NUMBERS, `At most ${MAX_CONTACT_NUMBERS} contact numbers`)
      .transform((list) => [...new Set(list.filter(Boolean))]),
    email: optionalEmail,
    address: optionalString(500),
    gstin,
    billing,
    print,
  })
  .partial();

export const assetParamSchema = z.object({
  asset: z.enum(['logo', 'favicon']),
});
