import { Router } from 'express';
import { validate } from '../../middlewares/validate.js';
import { requirePermission } from '../../middlewares/auth.js';
import { PERMISSIONS as P } from '../../constants/permissions.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { sendSuccess } from '../../utils/response.js';
import { idParamSchema } from '../../utils/validators.js';
import { actorContext } from '../../services/audit.js';
import {
  cancelPurchaseSchema,
  createPurchaseSchema,
  listPurchasesQuery,
  purchasePaymentSchema,
  updatePurchaseSchema,
  voidPaymentParams,
  voidPaymentSchema,
} from './purchase.validation.js';
import * as service from './purchase.service.js';

const router = Router();

const canView = requirePermission(P.PURCHASES_VIEW);
const canManage = requirePermission(P.PURCHASES_MANAGE);

router.get(
  '/',
  canView,
  validate({ query: listPurchasesQuery }),
  asyncHandler(async (req, res) => {
    const { data, meta } = await service.listPurchases(req.validatedQuery);
    sendSuccess(res, { data, meta });
  }),
);

router.post(
  '/',
  canManage,
  validate({ body: createPurchaseSchema }),
  asyncHandler(async (req, res) => {
    const { purchase, created } = await service.createPurchase(req.body, actorContext(req));
    sendSuccess(res, {
      statusCode: created ? 201 : 200,
      message: created ? `Purchase ${purchase.purchaseNo} saved. Stock updated.` : `Purchase ${purchase.purchaseNo} was already saved`,
      data: purchase,
      meta: { alreadySaved: !created },
    });
  }),
);

router.get(
  '/:id',
  canView,
  validate({ params: idParamSchema }),
  asyncHandler(async (req, res) => {
    sendSuccess(res, { data: await service.getPurchase(req.params.id) });
  }),
);

router.put(
  '/:id',
  canManage,
  validate({ params: idParamSchema, body: updatePurchaseSchema }),
  asyncHandler(async (req, res) => {
    const { purchase, changed } = await service.updatePurchase(req.params.id, req.body, actorContext(req));
    sendSuccess(res, { message: changed ? `Purchase ${purchase.purchaseNo} updated` : 'No changes to save', data: purchase });
  }),
);

router.post(
  '/:id/cancel',
  canManage,
  validate({ params: idParamSchema, body: cancelPurchaseSchema }),
  asyncHandler(async (req, res) => {
    const purchase = await service.cancelPurchase(req.params.id, req.body, actorContext(req));
    sendSuccess(res, { message: `Purchase ${purchase.purchaseNo} cancelled. Its stock was removed.`, data: purchase });
  }),
);

router.post(
  '/:id/payments',
  canManage,
  validate({ params: idParamSchema, body: purchasePaymentSchema }),
  asyncHandler(async (req, res) => {
    const { purchase, duplicate } = await service.addPurchasePayment(req.params.id, req.body, actorContext(req));
    sendSuccess(res, { message: duplicate ? 'This payment was already recorded' : 'Payment recorded', data: purchase });
  }),
);

router.post(
  '/:id/payments/:paymentId/void',
  canManage,
  validate({ params: voidPaymentParams, body: voidPaymentSchema }),
  asyncHandler(async (req, res) => {
    const purchase = await service.voidPurchasePayment(req.params.id, req.params.paymentId, req.body, actorContext(req));
    sendSuccess(res, { message: 'Payment voided', data: purchase });
  }),
);

export default router;
