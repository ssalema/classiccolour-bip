import { Router } from 'express';
import mongoose from 'mongoose';
import { authenticate, requirePermission } from '../middlewares/auth.js';
import { writeLimiter } from '../middlewares/rateLimiters.js';
import { PERMISSIONS as P } from '../constants/permissions.js';
import authRoutes from '../modules/auth/auth.routes.js';
import settingRoutes from '../modules/settings/setting.routes.js';
import userRoutes from '../modules/users/user.routes.js';
import customerRoutes from '../modules/customers/customer.routes.js';
import billRoutes from '../modules/bills/bill.routes.js';
import productRoutes from '../modules/products/product.routes.js';
import companyRoutes from '../modules/companies/company.routes.js';
import purchaseRoutes from '../modules/purchases/purchase.routes.js';
import dashboardRoutes from '../modules/dashboard/dashboard.routes.js';
import auditRoutes from '../modules/audit/audit.routes.js';

const router = Router();

router.get('/health', (_req, res) => {
  const dbUp = mongoose.connection.readyState === 1;
  // Public liveness probe: status only, no process details.
  res.set('Cache-Control', 'no-store');
  res.status(dbUp ? 200 : 503).json({ success: dbUp, message: dbUp ? 'OK' : 'Database unavailable' });
});

router.use('/auth', authRoutes);
// Public branding (GET /settings/public) is open; the rest of settings authenticates inside.
router.use('/settings', settingRoutes);

// Everything below needs a signed-in, active user; each route then checks its own permission.
const signedIn = [authenticate, writeLimiter];
router.use('/users', signedIn, requirePermission(P.USERS_MANAGE), userRoutes);
router.use('/customers', signedIn, customerRoutes);
router.use('/bills', signedIn, billRoutes);
router.use('/products', signedIn, productRoutes);
router.use('/companies', signedIn, companyRoutes);
router.use('/purchases', signedIn, purchaseRoutes);
router.use('/dashboard', signedIn, dashboardRoutes);
router.use('/audit-logs', signedIn, requirePermission(P.AUDIT_VIEW), auditRoutes);

export default router;
