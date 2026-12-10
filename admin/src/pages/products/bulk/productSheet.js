// Turns an uploaded product sheet into rows to review before they are added.

export const COLUMN_NAME = 'Product Name';
export const COLUMN_QTY = 'Qty';
export const COLUMN_RATE = 'Rate';

// Header spellings people commonly use for the same column.
const NAME_ALIASES = [COLUMN_NAME, 'Product', 'Name', 'Item', 'Item Name'];
const QTY_ALIASES = [COLUMN_QTY, 'Quantity', 'Opening Stock', 'Stock'];
const RATE_ALIASES = [COLUMN_RATE, 'Selling Price', 'Price', 'MRP'];

/** Same limits as the server. */
export const MAX_SHEET_ROWS = 1000;
const MAX_NAME = 150;
const MAX_QTY = 100_000;
const MAX_RATE = 100_000_000;

/** Rules shown above the drop area. */
export const SHEET_RULES = [
  `The first row must be a header with the columns "${COLUMN_NAME}", "${COLUMN_QTY}" and "${COLUMN_RATE}". Only "${COLUMN_NAME}" is required.`,
  `${COLUMN_QTY} is the opening stock already on the shelf, as a whole number. Leave it blank for none.`,
  `${COLUMN_RATE} is the selling price per item. Leave it blank to set it later.`,
  'A name already in your products is flagged and skipped. This screen only adds new products and never changes existing ones.',
  'List each product once. If a name repeats, only its first row is used.',
  `Up to ${MAX_SHEET_ROWS.toLocaleString('en-IN')} products per sheet.`,
];

const headerKey = (value) => String(value ?? '').trim().replace(/\s+/g, ' ').toLowerCase();

const findHeader = (headers, aliases) =>
  aliases.map((alias) => headers.find((h) => headerKey(h) === headerKey(alias))).find(Boolean) ?? null;

export const findColumns = (headers = []) => ({
  name: findHeader(headers, NAME_ALIASES),
  qty: findHeader(headers, QTY_ALIASES),
  rate: findHeader(headers, RATE_ALIASES),
});

/** "₹1,250.50" → 1250.5; blank → null; anything else → NaN. */
const parseNumber = (raw) => {
  const text = String(raw ?? '').trim().replace(/[₹,\s]/g, '').replace(/^rs\.?/i, '');
  if (!text) return null;
  const value = Number(text);
  return Number.isFinite(value) ? value : NaN;
};

const tidyName = (value) => String(value ?? '').trim().replace(/\s+/g, ' ');

/** Sheet records → review rows. Each row carries its first problem in `issue` ('' when fine). */
export const buildSheetRows = (records, columns) => {
  const seen = new Set();

  return records.map((record, index) => {
    // +2: the header is line 1.
    const line = index + 2;
    const name = tidyName(record[columns.name]);
    const rawQty = columns.qty ? String(record[columns.qty] ?? '').trim() : '';
    const rawRate = columns.rate ? String(record[columns.rate] ?? '').trim() : '';
    const qty = parseNumber(rawQty);
    const rate = parseNumber(rawRate);
    const row = { key: `row-${index}`, line, name, qty: qty ?? 0, rate: rate ?? 0 };

    if (!name) return { ...row, issue: `The ${COLUMN_NAME} cell is empty` };
    if (name.length > MAX_NAME) return { ...row, issue: `The name is longer than ${MAX_NAME} characters` };

    const key = name.toLowerCase();
    if (seen.has(key)) return { ...row, issue: 'Listed more than once. Only the first row is used' };
    seen.add(key);

    if (Number.isNaN(qty)) return { ...row, issue: `Qty "${rawQty}" is not a number` };
    if (qty < 0) return { ...row, issue: 'Qty cannot be negative' };
    if (!Number.isInteger(qty ?? 0)) return { ...row, issue: 'Qty must be a whole number' };
    if (qty > MAX_QTY) return { ...row, issue: 'Qty is too large' };

    if (Number.isNaN(rate)) return { ...row, issue: `Rate "${rawRate}" is not a number` };
    if (rate < 0) return { ...row, issue: 'Rate cannot be negative' };
    if (rate > MAX_RATE) return { ...row, issue: 'Rate is too large' };

    return { ...row, rate: Math.round((rate ?? 0) * 100) / 100, issue: '' };
  });
};

/** Merges the server check (one result per clean row, in order) into the rows. */
export const applyChecks = (rows, checks) => {
  const queue = [...checks];
  return rows.map((row) => {
    if (row.issue) return { ...row, ready: false };
    const check = queue.shift();
    if (!check?.available) return { ...row, ready: false, issue: check?.reason || 'This product cannot be added' };
    return { ...row, ready: true };
  });
};

export const toPayload = (rows) => rows.map(({ name, qty, rate }) => ({ name, qty, rate }));
