import { Router } from 'express';
import { validate } from '../../middlewares/validate.js';
import { requirePermission } from '../../middlewares/auth.js';
import { PERMISSIONS as P } from '../../constants/permissions.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { sendSuccess } from '../../utils/response.js';
import { idParamSchema } from '../../utils/validators.js';
import { actorContext } from '../../services/audit.js';
import {
  createCustomerSchema,
  updateCustomerSchema,
  ledgerQuery,
  listCustomersQuery,
  lookupQuery,
  optionsQuery,
  receivePaymentSchema,
  refundSchema,
} from './customer.validation.js';
import * as service from './customer.service.js';

const router = Router();

// Billing staff look customers up while creating bills, so bills.create also grants these reads.
const canView = requirePermission(P.CUSTOMERS_VIEW, P.BILLS_CREATE);
const canManage = requirePermission(P.CUSTOMERS_MANAGE);
const canPay = requirePermission(P.PAYMENTS_RECORD);

router.get(
  '/',
  canView,
  validate({ query: listCustomersQuery }),
  asyncHandler(async (req, res) => {
    const { data, meta } = await service.listCustomers(req.validatedQuery);
    sendSuccess(res, { data, meta });
  }),
);

router.get(
  '/options',
  canView,
  validate({ query: optionsQuery }),
  asyncHandler(async (req, res) => {
    sendSuccess(res, { data: await service.customerOptions(req.validatedQuery.search) });
  }),
);

router.get(
  '/lookup',
  canView,
  validate({ query: lookupQuery }),
  asyncHandler(async (req, res) => {
    res.set('Cache-Control', 'no-store');
    sendSuccess(res, { data: await service.findByPhone(req.validatedQuery.phone) });
  }),
);

router.post(
  '/',
  canManage,
  validate({ body: createCustomerSchema }),
  asyncHandler(async (req, res) => {
    const data = await service.createCustomer(req.body, actorContext(req));
    sendSuccess(res, { statusCode: 201, message: 'Customer added', data });
  }),
);

router.get(
  '/:id',
  canView,
  validate({ params: idParamSchema }),
  asyncHandler(async (req, res) => {
    sendSuccess(res, { data: await service.getCustomer(req.params.id) });
  }),
);

router.put(
  '/:id',
  canManage,
  validate({ params: idParamSchema, body: updateCustomerSchema }),
  asyncHandler(async (req, res) => {
    sendSuccess(res, { message: 'Customer updated', data: await service.updateCustomer(req.params.id, req.body, actorContext(req)) });
  }),
);

router.delete(
  '/:id',
  canManage,
  validate({ params: idParamSchema }),
  asyncHandler(async (req, res) => {
    const customer = await service.deleteCustomer(req.params.id, actorContext(req));
    sendSuccess(res, { message: `${customer.name} deleted` });
  }),
);

router.get(
  '/:id/payments',
  canView,
  validate({ params: idParamSchema, query: ledgerQuery }),
  asyncHandler(async (req, res) => {
    const { data, meta } = await service.listLedger(req.params.id, req.validatedQuery);
    sendSuccess(res, { data, meta });
  }),
);

router.post(
  '/:id/payments',
  canPay,
  validate({ params: idParamSchema, body: receivePaymentSchema }),
  asyncHandler(async (req, res) => {
    const result = await service.receivePayment(req.params.id, req.body, actorContext(req));
    const parts = [];
    if (result.opening) parts.push(`₹${result.opening} settled the opening balance`);
    if (result.allocated) parts.push(`₹${result.allocated} settled ${result.bills} bill${result.bills === 1 ? '' : 's'}`);
    if (result.toAdvance) parts.push(`₹${result.toAdvance} added to advance`);
    const message = result.duplicate ? 'This payment was already recorded' : `Payment recorded${parts.length ? `: ${parts.join(', ')}` : ''}`;
    sendSuccess(res, { message, data: result.customer });
  }),
);

router.post(
  '/:id/apply-advance',
  canPay,
  validate({ params: idParamSchema }),
  asyncHandler(async (req, res) => {
    const result = await service.applyAdvance(req.params.id, actorContext(req));
    const targets = [
      ...(result.opening ? ['the opening balance'] : []),
      ...(result.bills ? [`${result.bills} bill${result.bills === 1 ? '' : 's'}`] : []),
    ];
    sendSuccess(res, { message: `₹${result.applied} advance applied to ${targets.join(' and ')}`, data: result.customer });
  }),
);

router.post(
  '/:id/refund',
  canPay,
  validate({ params: idParamSchema, body: refundSchema }),
  asyncHandler(async (req, res) => {
    const result = await service.refundAdvance(req.params.id, req.body, actorContext(req));
    sendSuccess(res, { message: result.duplicate ? 'This refund was already recorded' : 'Advance refunded', data: result.customer });
  }),
);

export default router;
