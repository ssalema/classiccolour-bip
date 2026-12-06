export const API_PREFIX = '/api/v1';

export const REFRESH_COOKIE_NAME = 'cc_refresh';
export const REFRESH_COOKIE_PATH = `${API_PREFIX}/auth`;

/** Marks a browser that has signed in before (see utils/deviceTrust.js). */
export const DEVICE_COOKIE_NAME = 'cc_device';
export const DEVICE_TRUST_MS = 180 * 24 * 60 * 60 * 1000;

export const PAGINATION = Object.freeze({
  DEFAULT_PAGE: 1,
  DEFAULT_LIMIT: 10,
  MAX_LIMIT: 100,
});

export const UPLOAD = Object.freeze({
  MAX_FILE_SIZE: 2 * 1024 * 1024,
  // SVG is intentionally excluded: it can carry executable script.
  IMAGE_MIME_TYPES: ['image/png', 'image/jpeg', 'image/webp', 'image/x-icon', 'image/vnd.microsoft.icon'],
});

export const SETTINGS_KEY = 'site';

/** Business phone numbers that can be saved in settings (all print on bills). */
export const MAX_CONTACT_NUMBERS = 5;

/** Deleted bills stay in the recycle bin this long, then MongoDB removes them. */
export const BILL_RETENTION_DAYS = 30;

/** Units a product can be measured in. Pieces must be whole numbers. */
export const UNITS = Object.freeze({ LITRE: 'L', KILOGRAM: 'KG', PIECE: 'PCS' });
export const UNIT_VALUES = Object.values(UNITS);

export const PAYMENT_MODES = Object.freeze(['cash', 'upi', 'card', 'bank']);

/** Ledger rows that move real money use PAYMENT_MODES; these two are internal. */
export const LEDGER_MODE = Object.freeze({ ADVANCE: 'advance', ADJUSTMENT: 'adjustment' });

export const PAYMENT_KIND = Object.freeze({
  BILL_PAYMENT: 'bill_payment',
  ADVANCE_DEPOSIT: 'advance_deposit',
  ADVANCE_APPLIED: 'advance_applied',
  ADVANCE_REFUND: 'advance_refund',
});

export const PAYMENT_STATUS = Object.freeze({ PAID: 'paid', PARTIAL: 'partial', UNPAID: 'unpaid' });

export const STOCK_LEVEL = Object.freeze({ OK: 'ok', LOW: 'low', OUT: 'out' });

export const MOVEMENT_TYPES = Object.freeze([
  'opening',
  'purchase',
  'purchase_edit',
  'purchase_delete',
  'sale',
  'sale_edit',
  'adjustment',
]);

export const PURCHASE_PREFIX = 'PUR';

/** Largest money value and quantity accepted anywhere (₹10 crore / 1 lakh units). */
export const MAX_AMOUNT = 100_000_000;
export const MAX_QTY = 100_000;
