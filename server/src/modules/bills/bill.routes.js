import { Router } from 'express';
import { validate } from '../../middlewares/validate.js';
import { requirePermission } from '../../middlewares/auth.js';
import { PERMISSIONS as P } from '../../constants/permissions.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { sendSuccess } from '../../utils/response.js';
import { actorContext } from '../../services/audit.js';
import {
  billIdParam,
  billPaymentSchema,
  billSummaryQuery,
  cancelBillSchema,
  createBillSchema,
  deliveryPersonsQuery,
  listBillsQuery,
  nextNumberQuery,
  updateBillSchema,
} from './bill.validation.js';
import * as service from './bill.service.js';

const router = Router();

const canView = requirePermission(P.BILLS_VIEW);

router.get(
  '/',
  canView,
  validate({ query: listBillsQuery }),
  asyncHandler(async (req, res) => {
    const { data, meta } = await service.listBills(req.validatedQuery);
    sendSuccess(res, { data, meta });
  }),
);

router.get(
  '/summary',
  canView,
  validate({ query: billSummaryQuery }),
  asyncHandler(async (req, res) => {
    sendSuccess(res, { data: await service.summarizeBills(req.validatedQuery) });
  }),
);

router.get(
  '/next-number',
  requirePermission(P.BILLS_CREATE, P.BILLS_VIEW),
  validate({ query: nextNumberQuery }),
  asyncHandler(async (req, res) => {
    res.set('Cache-Control', 'no-store');
    sendSuccess(res, { data: { billNo: await service.nextBillNumber(req.validatedQuery.date ?? new Date()) } });
  }),
);

router.get(
  '/delivery-persons',
  requirePermission(P.BILLS_CREATE, P.BILLS_EDIT),
  validate({ query: deliveryPersonsQuery }),
  asyncHandler(async (req, res) => {
    sendSuccess(res, { data: await service.deliveryPersons(req.validatedQuery.search) });
  }),
);

router.post(
  '/',
  requirePermission(P.BILLS_CREATE),
  validate({ body: createBillSchema }),
  asyncHandler(async (req, res) => {
    const { bill, created } = await service.createBill(req.body, actorContext(req));
    sendSuccess(res, {
      statusCode: created ? 201 : 200,
      message: created ? `Bill ${bill.billNo} saved` : `Bill ${bill.billNo} was already saved`,
      data: bill,
      meta: { alreadySaved: !created },
    });
  }),
);

router.get(
  '/:id',
  canView,
  validate({ params: billIdParam }),
  asyncHandler(async (req, res) => {
    sendSuccess(res, { data: await service.getBill(req.params.id) });
  }),
);

router.put(
  '/:id',
  requirePermission(P.BILLS_EDIT),
  validate({ params: billIdParam, body: updateBillSchema }),
  asyncHandler(async (req, res) => {
    const { bill, changed, movedToAdvance } = await service.updateBill(req.params.id, req.body, actorContext(req));
    let message = changed ? `Bill ${bill.billNo} updated` : `No changes to save in bill ${bill.billNo}`;
    if (movedToAdvance) message += `. ₹${movedToAdvance} was returned to the customer's advance.`;
    sendSuccess(res, { message, data: bill, meta: { changed, movedToAdvance: movedToAdvance ?? 0 } });
  }),
);

router.post(
  '/:id/payments',
  requirePermission(P.PAYMENTS_RECORD),
  validate({ params: billIdParam, body: billPaymentSchema }),
  asyncHandler(async (req, res) => {
    const { bill, excess, duplicate } = await service.addBillPayment(req.params.id, req.body, actorContext(req));
    let message = duplicate ? 'This payment was already recorded' : 'Payment recorded';
    if (excess) message += `. ₹${excess} extra was added to the customer's advance.`;
    sendSuccess(res, { message, data: bill });
  }),
);

router.post(
  '/:id/cancel',
  requirePermission(P.BILLS_CANCEL),
  validate({ params: billIdParam, body: cancelBillSchema }),
  asyncHandler(async (req, res) => {
    const bill = await service.cancelBill(req.params.id, req.body, actorContext(req));
    sendSuccess(res, { message: `Bill ${bill.billNo} cancelled`, data: bill });
  }),
);

export default router;
