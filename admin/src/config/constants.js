// Runtime config (public/config.js) overrides the build-time API URL.
export const API_BASE_URL = (window.__APP_CONFIG__?.API_URL || import.meta.env.VITE_API_URL || '/api/v1').replace(/\/+$/, '');

export const ROWS_PER_PAGE_OPTIONS = [10, 25, 50, 100];

export const PERIODS = Object.freeze({
  MONTHLY: 'monthly',
  YEARLY: 'yearly',
  ALL: 'all',
  CUSTOM: 'custom',
});

/** Units (mirror the server). PCS is counted in whole numbers; L and KG allow 3 decimals. */
export const UNITS = Object.freeze({ L: 'L', KG: 'KG', PCS: 'PCS' });
export const UNIT_OPTIONS = [
  { value: 'L', label: 'Litre (L)' },
  { value: 'KG', label: 'Kilogram (KG)' },
  { value: 'PCS', label: 'Pieces (PCS)' },
];

export const PAYMENT_MODES = ['cash', 'upi', 'card', 'bank'];
export const PAYMENT_MODE_LABELS = Object.freeze({
  cash: 'Cash',
  upi: 'UPI',
  card: 'Card',
  bank: 'Bank transfer',
  advance: 'Advance',
  adjustment: 'Adjustment',
});

export const PAYMENT_STATUS = Object.freeze({ PAID: 'paid', PARTIAL: 'partial', UNPAID: 'unpaid' });

export const PAYMENT_STATUS_META = Object.freeze({
  paid: { label: 'Paid', color: 'success' },
  partial: { label: 'Partial', color: 'warning' },
  unpaid: { label: 'Unpaid', color: 'error' },
});

/** Mirrors the server: deleted bills stay in the recycle bin this long. */
export const BILL_RETENTION_DAYS = 30;

export const BILL_STATUS_FILTERS = [
  { value: 'all', label: 'All bills' },
  { value: 'paid', label: 'Paid' },
  { value: 'partial', label: 'Partial' },
  { value: 'unpaid', label: 'Unpaid' },
];

export const LEDGER_KIND_LABELS = Object.freeze({
  bill_payment: 'Bill payment',
  advance_deposit: 'Advance received',
  advance_applied: 'Advance used',
  advance_refund: 'Advance refunded',
});

export const STOCK_LEVEL_META = Object.freeze({
  ok: { label: 'In stock', color: 'success' },
  low: { label: 'Low stock', color: 'warning' },
  out: { label: 'Out of stock', color: 'error' },
});

export const MOVEMENT_LABELS = Object.freeze({
  opening: 'Opening stock',
  purchase: 'Purchase',
  purchase_edit: 'Purchase edited',
  purchase_delete: 'Purchase deleted',
  sale: 'Sale',
  sale_edit: 'Bill edited',
  adjustment: 'Adjustment',
});

/** A5 sheet; more rows than this continue on a second page. */
export const A5_ITEM_LIMIT = 14;

/** Business phone numbers that can be saved in settings; all of them print on bills (matches the server). */
export const MAX_CONTACT_NUMBERS = 5;

export const ROUTES = Object.freeze({
  LOGIN: '/login',
  HOME: '/',
  BILLING_DASHBOARD: '/dashboard/billing',
  PURCHASE_DASHBOARD: '/dashboard/purchase',
  BILLS: '/bills',
  BILL_CREATE: '/bills/new',
  billDetail: (id) => `/bills/${id}`,
  billEdit: (id) => `/bills/${id}/edit`,
  BILL_RECYCLE_BIN: '/bills/recycle-bin',
  CUSTOMERS: '/customers',
  customerDetail: (id) => `/customers/${id}`,
  PURCHASES: '/purchases',
  PURCHASE_CREATE: '/purchases/new',
  purchaseDetail: (id) => `/purchases/${id}`,
  purchaseEdit: (id) => `/purchases/${id}/edit`,
  COMPANIES: '/companies',
  companyDetail: (id) => `/companies/${id}`,
  PRODUCTS: '/products',
  productDetail: (id) => `/products/${id}`,
  SETTINGS: '/settings',
  settingsTab: (tab) => `/settings?tab=${tab}`,
});
