import { Router } from 'express';
import { z } from 'zod';
import { AuditLog } from '../../models/AuditLog.js';
import { validate } from '../../middlewares/validate.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { sendSuccess } from '../../utils/response.js';
import { buildPaginationMeta, dateRange, escapeRegex } from '../../utils/query.js';
import { optionalDate, optionalObjectId, paginationQuery, validRange } from '../../utils/validators.js';

const router = Router();

const ENTITIES = ['Bill', 'Customer', 'Purchase', 'Company', 'Product', 'Setting', 'User'];

const listQuery = z
  .object({
    page: paginationQuery.page,
    limit: paginationQuery.limit,
    search: paginationQuery.search,
    entity: z.preprocess((v) => (v === '' ? undefined : v), z.enum(ENTITIES).optional()),
    entityId: optionalObjectId,
    user: optionalObjectId,
    from: optionalDate,
    to: optionalDate,
  })
  .refine(...validRange);

/** Activity log for owners: who changed money, stock, settings or users, and when. */
router.get(
  '/',
  validate({ query: listQuery }),
  asyncHandler(async (req, res) => {
    const { page, limit, search, entity, entityId, user, from, to } = req.validatedQuery;
    const filter = {};
    if (entity) filter.entity = entity;
    if (entityId) filter.entityId = entityId;
    if (user) filter.by = user;
    const range = dateRange(from, to);
    if (range) filter.createdAt = range;
    if (search) {
      const rx = new RegExp(escapeRegex(search), 'i');
      filter.$or = [{ label: rx }, { summary: rx }, { byName: rx }, { action: rx }];
    }
    const [rows, total] = await Promise.all([
      AuditLog.find(filter).sort({ createdAt: -1, _id: -1 }).skip((page - 1) * limit).limit(limit).select('-ip').lean(),
      AuditLog.countDocuments(filter),
    ]);
    sendSuccess(res, { data: rows, meta: buildPaginationMeta({ page, limit, total }) });
  }),
);

export default router;
