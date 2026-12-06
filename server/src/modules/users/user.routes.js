import { Router } from 'express';
import { validate } from '../../middlewares/validate.js';
import { sensitiveLimiter } from '../../middlewares/rateLimiters.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { sendSuccess } from '../../utils/response.js';
import { idParamSchema } from '../../utils/validators.js';
import { actorContext } from '../../services/audit.js';
import { createUserSchema, resetPasswordSchema, updateUserSchema } from './user.validation.js';
import * as service from './user.service.js';

const router = Router();

router.get(
  '/',
  asyncHandler(async (_req, res) => {
    sendSuccess(res, { data: await service.listUsers() });
  }),
);

router.post(
  '/',
  validate({ body: createUserSchema }),
  asyncHandler(async (req, res) => {
    const user = await service.createUser(req.body, actorContext(req));
    sendSuccess(res, { statusCode: 201, message: `User ${user.email} added`, data: user });
  }),
);

router.put(
  '/:id',
  validate({ params: idParamSchema, body: updateUserSchema }),
  asyncHandler(async (req, res) => {
    const user = await service.updateUser(req.params.id, req.body, actorContext(req));
    sendSuccess(res, { message: `User ${user.email || user.username} updated`, data: user });
  }),
);

router.post(
  '/:id/reset-password',
  sensitiveLimiter,
  validate({ params: idParamSchema, body: resetPasswordSchema }),
  asyncHandler(async (req, res) => {
    await service.resetUserPassword(req.params.id, req.body, actorContext(req));
    sendSuccess(res, { message: 'Password reset. The user has been signed out everywhere.' });
  }),
);

router.delete(
  '/:id',
  validate({ params: idParamSchema }),
  asyncHandler(async (req, res) => {
    const user = await service.deleteUser(req.params.id, actorContext(req));
    sendSuccess(res, { message: `User ${user.email || user.username} removed` });
  }),
);

export default router;
