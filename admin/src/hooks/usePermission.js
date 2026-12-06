import { useCallback } from 'react';
import { useAuth } from '../context/AuthContext';
import { ROUTES } from '../config/constants';
import { P } from '../config/permissions';

/** `can(a, b)` is true when the signed-in user has any of the given permissions (every user has all of them). */
export function usePermission() {
  const { user } = useAuth();
  const perms = user?.permissions;
  const can = useCallback((...wanted) => Boolean(perms && wanted.some((p) => perms.includes(p))), [perms]);
  return { can };
}

/** First screen this user may open. */
export function homeRouteFor(user) {
  const perms = user?.permissions ?? [];
  if (perms.includes(P.BILLING_DASHBOARD)) return ROUTES.BILLING_DASHBOARD;
  if (perms.includes(P.PURCHASE_DASHBOARD)) return ROUTES.PURCHASE_DASHBOARD;
  if (perms.includes(P.BILLS_VIEW)) return ROUTES.BILLS;
  if (perms.includes(P.PRODUCTS_VIEW)) return ROUTES.PRODUCTS;
  return ROUTES.SETTINGS;
}
