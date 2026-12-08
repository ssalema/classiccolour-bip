import { z } from 'zod';
import { PAYMENT_MODES } from '../../constants/index.js';
import { optionalDate, optionalObjectId, validRange } from '../../utils/validators.js';
import { LEDGER_TYPES, TXN_TYPES } from './ledger.catalog.js';

/** "a,b,c" (or a repeated param) → ['a','b','c'], each one of `allowed`. */
const list = (allowed) =>
  z.preprocess(
    (v) => {
      if (v === undefined || v === null || v === '') return undefined;
      const parts = (Array.isArray(v) ? v : String(v).split(',')).map((s) => String(s).trim()).filter(Boolean);
      return parts.length ? [...new Set(parts)] : undefined;
    },
    z.array(z.enum(allowed)).max(allowed.length).optional(),
  );

const flag = (fallback) =>
  z.preprocess((v) => (v === undefined || v === '' ? undefined : v === true || v === 'true' || v === '1'), z.boolean().default(fallback));

export const partyParams = z.object({ kind: z.enum(['customer', 'company', 'product']) });

export const ledgerParams = z.object({ type: z.enum(LEDGER_TYPES) });

export const ledgerQuery = z
  .object({
    view: z.enum(['detailed', 'summary']).default('detailed'),
    // An id, or nothing for every customer / supplier / product.
    party: optionalObjectId,
    partyType: z.enum(['customer', 'supplier']).default('customer'),
    from: optionalDate,
    to: optionalDate,
    types: list(TXN_TYPES),
    modes: list(PAYMENT_MODES),
    showCancelled: flag(true),
    showAdjustments: flag(true),
    hideEmpty: flag(true),
  })
  .refine(...validRange);
