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
  bulkIdsSchema,
  createBillSchema,
  deleteBillSchema,
  deliveryPersonsQuery,
  listBillsQuery,
  listTrashQuery,
  nextNumberQuery,
  updateBillSchema,
} from './bill.validation.js';
import * as service from './bill.service.js';
import { roundMoney } from '../../utils/money.js';

const router = Router();

const canView = requirePermission(P.BILLS_VIEW);
const canDelete = requirePermission(P.BILLS_DELETE);

// Recycle bin routes come before "/:id" so "trash" is never read as an id.
router.get(
  '/trash',
  canDelete,
  validate({ query: listTrashQuery }),
  asyncHandler(async (req, res) => {
    const { data, meta } = await service.listDeletedBills(req.validatedQuery);
    sendSuccess(res, { data, meta });
  }),
);

const billsWord = (n) => `${n} ${n === 1 ? 'bill' : 'bills'}`;

router.post(
  '/trash/restore',
  canDelete,
  validate({ body: bulkIdsSchema }),
  asyncHandler(async (req, res) => {
    const restored = await service.restoreBills(req.body.ids, actorContext(req));
    sendSuccess(res, { message: `${billsWord(restored)} restored`, data: { restored } });
  }),
);

router.post(
  '/trash/purge',
  canDelete,
  validate({ body: bulkIdsSchema }),
  asyncHandler(async (req, res) => {
    const deleted = await service.purgeBills(req.body.ids, actorContext(req));
    sendSuccess(res, { message: `${billsWord(deleted)} removed from the recycle bin`, data: { deleted } });
  }),
);

router.post(
  '/trash/:id/restore',
  canDelete,
  validate({ params: billIdParam }),
  asyncHandler(async (req, res) => {
    const bill = await service.restoreBill(req.params.id, actorContext(req));
    // A retained bill comes back with its payments; a deleted one comes back unpaid.
    const how = bill.paidAmount + bill.advanceApplied > 0 ? 'with its payments' : 'as an unpaid bill';
    sendSuccess(res, { message: `Bill ${bill.billNo} restored ${how}`, data: bill });
  }),
);

router.delete(
  '/trash/:id',
  canDelete,
  validate({ params: billIdParam }),
  asyncHandler(async (req, res) => {
    const bill = await service.purgeBill(req.params.id, actorContext(req));
    sendSuccess(res, {
      message: bill.retainedAt ? `Bill ${bill.billNo} removed from the recycle bin; it stays in the books as a completed sale` : `Bill ${bill.billNo} permanently deleted`,
    });
  }),
);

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
  // Taking money with the edit also needs the payments permission.
  (req, res, next) => {
    const pay = req.body.payment;
    return pay && (pay.amount > 0 || pay.useAdvance) ? requirePermission(P.PAYMENTS_RECORD)(req, res, next) : next();
  },
  asyncHandler(async (req, res) => {
    const { bill, changed, replayed, movedToAdvance, payment } = await service.updateBill(req.params.id, req.body, actorContext(req));
    let message = changed || replayed ? `Bill ${bill.billNo} updated` : `No changes to save in bill ${bill.billNo}`;
    if (movedToAdvance) message += `. ₹${movedToAdvance} was returned to the customer's advance.`;
    if (payment) {
      const received = roundMoney(payment.cash + payment.advance);
      if (received) message += `. ₹${received} recorded as paid.`;
      if (payment.excess) message += ` ₹${payment.excess} added to the customer's advance.`;
    }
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

router.delete(
  '/:id',
  canDelete,
  validate({ params: billIdParam, body: deleteBillSchema }),
  asyncHandler(async (req, res) => {
    const bill = await service.deleteBill(req.params.id, req.body ?? {}, actorContext(req));
    const how = bill.retainedAt ? ' and retained as a completed sale' : '';
    sendSuccess(res, { message: `Bill ${bill.billNo} moved to the recycle bin${how}`, data: bill });
  }),
);

export default router;
