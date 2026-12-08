import { Router } from 'express';
import { validate } from '../../middlewares/validate.js';
import { requirePermission } from '../../middlewares/auth.js';
import { PERMISSIONS as P } from '../../constants/permissions.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { sendSuccess } from '../../utils/response.js';
import { ledgerCatalog } from './ledger.catalog.js';
import { ledgerParams, ledgerQuery, partyParams } from './ledger.validation.js';
import { buildLedger, partyList } from './ledger.service.js';

const router = Router();

router.use(requirePermission(P.LEDGERS_VIEW));

/** Ledger types with their transaction types, payment modes and column names. */
router.get(
  '/catalog',
  asyncHandler(async (_req, res) => {
    res.set('Cache-Control', 'private, max-age=300');
    sendSuccess(res, { data: ledgerCatalog() });
  }),
);

/** Every customer, supplier or product, for the account picker. */
router.get(
  '/parties/:kind',
  validate({ params: partyParams }),
  asyncHandler(async (req, res) => {
    res.set('Cache-Control', 'private, no-store');
    sendSuccess(res, { data: await partyList(req.params.kind) });
  }),
);

/** One ledger report, computed from the live transactions. Never cached: it must show the latest entry. */
router.get(
  '/:type',
  validate({ params: ledgerParams, query: ledgerQuery }),
  asyncHandler(async (req, res) => {
    res.set('Cache-Control', 'private, no-store');
    sendSuccess(res, { data: await buildLedger(req.params.type, req.validatedQuery) });
  }),
);

export default router;
