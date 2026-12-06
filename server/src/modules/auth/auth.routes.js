import { Router } from 'express';
import { validate } from '../../middlewares/validate.js';
import { accountLoginLimiter, loginLimiter, sessionLimiter } from '../../middlewares/rateLimiters.js';
import { requireTrustedOrigin } from '../../middlewares/originCheck.js';
import { loginSchema } from './auth.validation.js';
import * as controller from './auth.controller.js';

const router = Router();

router.post(
  '/login',
  requireTrustedOrigin,
  loginLimiter,
  accountLoginLimiter,
  validate({ body: loginSchema }),
  controller.login,
);
router.post('/refresh', requireTrustedOrigin, sessionLimiter, controller.refresh);
router.post('/logout', requireTrustedOrigin, sessionLimiter, controller.logout);

export default router;
