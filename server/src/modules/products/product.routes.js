import { Router } from 'express';
import { validate } from '../../middlewares/validate.js';
import { requirePermission } from '../../middlewares/auth.js';
import { uploadLimiter } from '../../middlewares/rateLimiters.js';
import { singleImage } from '../../middlewares/upload.js';
import { PERMISSIONS as P } from '../../constants/permissions.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { sendSuccess } from '../../utils/response.js';
import { idParamSchema } from '../../utils/validators.js';
import { actorContext } from '../../services/audit.js';
import {
  adjustStockSchema,
  bulkCreateSchema,
  bulkPreviewSchema,
  createProductSchema,
  historyQuery,
  listProductsQuery,
  optionsQuery,
  updateProductSchema,
} from './product.validation.js';
import * as service from './product.service.js';

const router = Router();

const canView = requirePermission(P.PRODUCTS_VIEW);
// Bill and purchase editors need the product picker even without the Products screen.
const canPick = requirePermission(P.PRODUCTS_VIEW, P.BILLS_CREATE, P.BILLS_EDIT, P.PURCHASES_MANAGE);
const canManage = requirePermission(P.PRODUCTS_MANAGE);

router.get(
  '/',
  canView,
  validate({ query: listProductsQuery }),
  asyncHandler(async (req, res) => {
    const { data, meta } = await service.listProducts(req.validatedQuery);
    sendSuccess(res, { data, meta });
  }),
);

router.get(
  '/options',
  canPick,
  validate({ query: optionsQuery }),
  asyncHandler(async (req, res) => {
    sendSuccess(res, { data: await service.productOptions(req.validatedQuery) });
  }),
);

router.get(
  '/low-stock',
  canPick,
  asyncHandler(async (_req, res) => {
    sendSuccess(res, { data: await service.lowStockProducts(20) });
  }),
);

router.post(
  '/',
  canManage,
  validate({ body: createProductSchema }),
  asyncHandler(async (req, res) => {
    const data = await service.createProduct(req.body, actorContext(req));
    sendSuccess(res, { statusCode: 201, message: `${data.name} added`, data });
  }),
);

// Bulk upload from a sheet: check the names first, then add the rows that can be added.
router.post(
  '/bulk/preview',
  canManage,
  validate({ body: bulkPreviewSchema }),
  asyncHandler(async (req, res) => {
    sendSuccess(res, { data: await service.previewBulkProducts(req.body.names) });
  }),
);

router.post(
  '/bulk',
  canManage,
  validate({ body: bulkCreateSchema }),
  asyncHandler(async (req, res) => {
    const data = await service.bulkCreateProducts(req.body.items, actorContext(req));
    const message = data.created ? `${data.created} product${data.created === 1 ? '' : 's'} added` : 'No products were added';
    sendSuccess(res, { statusCode: data.created ? 201 : 200, message, data });
  }),
);

router.get(
  '/:id',
  canView,
  validate({ params: idParamSchema }),
  asyncHandler(async (req, res) => {
    sendSuccess(res, { data: await service.getProduct(req.params.id) });
  }),
);

router.put(
  '/:id',
  canManage,
  validate({ params: idParamSchema, body: updateProductSchema }),
  asyncHandler(async (req, res) => {
    const { product, changed } = await service.updateProduct(req.params.id, req.body, actorContext(req));
    sendSuccess(res, { message: changed ? `${product.name} updated` : 'No changes to save', data: product });
  }),
);

router.delete(
  '/:id',
  canManage,
  validate({ params: idParamSchema }),
  asyncHandler(async (req, res) => {
    const product = await service.deleteProduct(req.params.id, actorContext(req));
    sendSuccess(res, { message: `${product.name} deleted` });
  }),
);

router.post(
  '/:id/image',
  canManage,
  validate({ params: idParamSchema }),
  uploadLimiter,
  singleImage('file'),
  asyncHandler(async (req, res) => {
    sendSuccess(res, { message: 'Image updated', data: await service.uploadProductImage(req.params.id, req.file, actorContext(req)) });
  }),
);

router.delete(
  '/:id/image',
  canManage,
  validate({ params: idParamSchema }),
  asyncHandler(async (req, res) => {
    sendSuccess(res, { message: 'Image removed', data: await service.removeProductImage(req.params.id, actorContext(req)) });
  }),
);

router.post(
  '/:id/adjust-stock',
  requirePermission(P.STOCK_ADJUST),
  validate({ params: idParamSchema, body: adjustStockSchema }),
  asyncHandler(async (req, res) => {
    const { product } = await service.adjustStock(req.params.id, req.body, actorContext(req));
    sendSuccess(res, { message: `Stock updated: ${product.stock} in hand`, data: product });
  }),
);

router.get(
  '/:id/movements',
  canView,
  validate({ params: idParamSchema, query: historyQuery }),
  asyncHandler(async (req, res) => {
    const { data, meta } = await service.listMovements(req.params.id, req.validatedQuery);
    sendSuccess(res, { data, meta });
  }),
);

router.get(
  '/:id/price-history',
  canView,
  validate({ params: idParamSchema, query: historyQuery }),
  asyncHandler(async (req, res) => {
    const { data, meta } = await service.listPriceHistory(req.params.id, req.validatedQuery);
    sendSuccess(res, { data, meta });
  }),
);

export default router;
