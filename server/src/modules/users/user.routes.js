import { Router } from 'express';
import { validate } from '../../middlewares/validate.js';
import { sensitiveLimiter, uploadLimiter } from '../../middlewares/rateLimiters.js';
import { singleImage } from '../../middlewares/upload.js';
import { setDeviceCookie } from '../../utils/deviceTrust.js';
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
    // The trusted-device cookie is bound to the login ID, so re-issue it when you change your own email.
    if (String(user._id) === req.user.id) setDeviceCookie(res, user.email || user.username);
    sendSuccess(res, { message: `User ${user.email || user.username} updated`, data: user });
  }),
);

router.post(
  '/:id/reset-password',
  sensitiveLimiter,
  validate({ params: idParamSchema, body: resetPasswordSchema }),
  asyncHandler(async (req, res) => {
    const session = await service.resetUserPassword(req.params.id, req.body, { ...actorContext(req), sessionId: req.user.sessionId });
    sendSuccess(res, {
      message: session ? 'Password changed. Other devices have been signed out.' : 'Password reset. The user has been signed out everywhere.',
      data: session,
    });
  }),
);

router.post(
  '/:id/avatar',
  uploadLimiter,
  validate({ params: idParamSchema }),
  singleImage('file'),
  asyncHandler(async (req, res) => {
    const data = await service.setUserAvatar(req.params.id, req.file, actorContext(req));
    sendSuccess(res, { message: 'Profile photo updated', data });
  }),
);

router.delete(
  '/:id/avatar',
  validate({ params: idParamSchema }),
  asyncHandler(async (req, res) => {
    const data = await service.removeUserAvatar(req.params.id, actorContext(req));
    sendSuccess(res, { message: 'Profile photo removed', data });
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
