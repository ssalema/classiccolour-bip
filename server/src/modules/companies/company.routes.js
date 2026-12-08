import { Router } from 'express';
import { validate } from '../../middlewares/validate.js';
import { requirePermission } from '../../middlewares/auth.js';
import { PERMISSIONS as P } from '../../constants/permissions.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { sendSuccess } from '../../utils/response.js';
import { idParamSchema } from '../../utils/validators.js';
import { actorContext } from '../../services/audit.js';
import { companyPaymentSchema, companySchema, updateCompanySchema, ledgerQuery, listCompaniesQuery, optionsQuery } from './company.validation.js';
import * as service from './company.service.js';

const router = Router();

const canView = requirePermission(P.COMPANIES_VIEW, P.PURCHASES_MANAGE);
const canManage = requirePermission(P.COMPANIES_MANAGE);

router.get(
  '/',
  canView,
  validate({ query: listCompaniesQuery }),
  asyncHandler(async (req, res) => {
    const { data, meta } = await service.listCompanies(req.validatedQuery);
    sendSuccess(res, { data, meta });
  }),
);

router.get(
  '/options',
  canView,
  validate({ query: optionsQuery }),
  asyncHandler(async (req, res) => {
    sendSuccess(res, { data: await service.companyOptions(req.validatedQuery.search) });
  }),
);

router.post(
  '/',
  requirePermission(P.COMPANIES_MANAGE, P.PURCHASES_MANAGE),
  validate({ body: companySchema }),
  asyncHandler(async (req, res) => {
    const data = await service.createCompany(req.body, actorContext(req));
    sendSuccess(res, { statusCode: 201, message: `${data.name} added`, data });
  }),
);

router.get(
  '/:id',
  canView,
  validate({ params: idParamSchema }),
  asyncHandler(async (req, res) => {
    sendSuccess(res, { data: await service.getCompany(req.params.id) });
  }),
);

router.put(
  '/:id',
  canManage,
  validate({ params: idParamSchema, body: updateCompanySchema }),
  asyncHandler(async (req, res) => {
    sendSuccess(res, { message: 'Company updated', data: await service.updateCompany(req.params.id, req.body, actorContext(req)) });
  }),
);

router.delete(
  '/:id',
  canManage,
  validate({ params: idParamSchema }),
  asyncHandler(async (req, res) => {
    const company = await service.deleteCompany(req.params.id, actorContext(req));
    sendSuccess(res, { message: `${company.name} deleted` });
  }),
);

router.get(
  '/:id/payments',
  canView,
  validate({ params: idParamSchema, query: ledgerQuery }),
  asyncHandler(async (req, res) => {
    const { data, meta } = await service.listCompanyPayments(req.params.id, req.validatedQuery);
    sendSuccess(res, { data, meta });
  }),
);

router.post(
  '/:id/payments',
  requirePermission(P.PURCHASES_MANAGE),
  validate({ params: idParamSchema, body: companyPaymentSchema }),
  asyncHandler(async (req, res) => {
    const result = await service.payCompany(req.params.id, req.body, actorContext(req));
    const message = result.duplicate
      ? 'This payment was already recorded'
      : `Payment recorded against ${result.purchases} purchase${result.purchases === 1 ? '' : 's'}`;
    sendSuccess(res, { message, data: result.company });
  }),
);

export default router;
