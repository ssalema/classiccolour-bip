/** Every permission the API checks. The admin panel mirrors this list (src/config/permissions.js). */
export const PERMISSIONS = Object.freeze({
  BILLING_DASHBOARD: 'billing.dashboard',
  BILLS_VIEW: 'bills.view',
  BILLS_CREATE: 'bills.create',
  BILLS_EDIT: 'bills.edit',
  BILLS_CANCEL: 'bills.cancel',
  PAYMENTS_RECORD: 'payments.record',
  CUSTOMERS_VIEW: 'customers.view',
  CUSTOMERS_MANAGE: 'customers.manage',
  PURCHASE_DASHBOARD: 'purchase.dashboard',
  PURCHASES_VIEW: 'purchases.view',
  PURCHASES_MANAGE: 'purchases.manage',
  COMPANIES_VIEW: 'companies.view',
  COMPANIES_MANAGE: 'companies.manage',
  PRODUCTS_VIEW: 'products.view',
  PRODUCTS_MANAGE: 'products.manage',
  STOCK_ADJUST: 'stock.adjust',
  SETTINGS_MANAGE: 'settings.manage',
  USERS_MANAGE: 'users.manage',
  AUDIT_VIEW: 'audit.view',
});

/** There are no roles: every active user can do everything. Checks stay so routes keep one place to guard. */
export const ALL_PERMISSIONS = Object.freeze(Object.values(PERMISSIONS));

export const permissionsFor = () => ALL_PERMISSIONS;

export const hasPermission = (permission) => ALL_PERMISSIONS.includes(permission);
