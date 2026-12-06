import { Router } from 'express';
import { z } from 'zod';
import { validate } from '../../middlewares/validate.js';
import { requirePermission } from '../../middlewares/auth.js';
import { PERMISSIONS as P } from '../../constants/permissions.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { sendSuccess } from '../../utils/response.js';
import { optionalDate, validRange } from '../../utils/validators.js';
import { currentYear } from '../../utils/timezone.js';
import * as service from './dashboard.service.js';

const router = Router();

// No range = all time. The panel sends month / year / custom ranges as from-to.
const rangeQuery = z.object({ from: optionalDate, to: optionalDate }).refine(...validRange);
const yearQuery = z.object({ year: z.coerce.number().int().min(2000).max(2100).optional() });

const billing = requirePermission(P.BILLING_DASHBOARD);
const purchase = requirePermission(P.PURCHASE_DASHBOARD);

const noCache = (res) => res.set('Cache-Control', 'private, no-cache');

router.get(
  '/billing',
  billing,
  validate({ query: rangeQuery }),
  asyncHandler(async (req, res) => {
    noCache(res);
    sendSuccess(res, { data: await service.billingDashboard(req.validatedQuery) });
  }),
);

router.get(
  '/billing/monthly',
  billing,
  validate({ query: yearQuery }),
  asyncHandler(async (req, res) => {
    noCache(res);
    sendSuccess(res, { data: await service.billingMonthly(req.validatedQuery.year ?? currentYear()) });
  }),
);

router.get(
  '/billing/yearly',
  billing,
  asyncHandler(async (_req, res) => {
    noCache(res);
    sendSuccess(res, { data: await service.billingYearly() });
  }),
);

router.get(
  '/purchase',
  purchase,
  validate({ query: rangeQuery }),
  asyncHandler(async (req, res) => {
    noCache(res);
    sendSuccess(res, { data: await service.purchaseDashboard(req.validatedQuery) });
  }),
);

router.get(
  '/purchase/monthly',
  purchase,
  validate({ query: yearQuery }),
  asyncHandler(async (req, res) => {
    noCache(res);
    sendSuccess(res, { data: await service.purchaseMonthly(req.validatedQuery.year ?? currentYear()) });
  }),
);

router.get(
  '/purchase/yearly',
  purchase,
  asyncHandler(async (_req, res) => {
    noCache(res);
    sendSuccess(res, { data: await service.purchaseYearly() });
  }),
);

export default router;
