import { appTime, appWall, now } from '../../utils/appTime';
import { formatAmount, formatCurrency, safeFileName } from '../../utils/format';
import { formatQty } from '../products/format';

/** Shared by the screen, the PDF and the Excel file, so all three read the same. */

// Periods

export const PERIOD_PRESETS = Object.freeze({
  THIS_MONTH: 'this_month',
  LAST_MONTH: 'last_month',
  THIS_FY: 'this_fy',
  LAST_FY: 'last_fy',
  CUSTOM: 'custom',
  ALL: 'all',
});

/** Start year of the financial year a day falls in (FY 2026-27 → 2026). */
export function fyStartYear(day, startMonth = 4) {
  return day.month() + 1 >= startMonth ? day.year() : day.year() - 1;
}

export function fyLabel(startYear, startMonth = 4) {
  if (startMonth === 1) return `FY ${startYear}`;
  return `FY ${startYear}-${String((startYear + 1) % 100).padStart(2, '0')}`;
}

function fyRange(startYear, startMonth = 4) {
  const start = appWall(`${startYear}-${String(startMonth).padStart(2, '0')}-01`).startOf('day');
  return { from: start, to: start.add(1, 'year').subtract(1, 'millisecond') };
}

/** Financial years offered in the period picker: the current one and the five before it. */
export function fyOptions(startMonth = 4, count = 6) {
  const current = fyStartYear(now(), startMonth);
  return Array.from({ length: count }, (_, i) => ({ value: `fy:${current - i}`, label: fyLabel(current - i, startMonth) }));
}

/**
 * Period → { from, to } (ISO, app timezone) and a label.
 * `period` is a preset, "fy:2025", or "custom" with `from`/`to` as YYYY-MM-DD.
 */
export function resolvePeriod({ period, from, to }, startMonth = 4) {
  const today = now();
  const fmt = (d) => d.format('DD MMM YYYY');
  const span = (a, b, label) => ({ from: a.toISOString(), to: b.toISOString(), label: label ?? `${fmt(a)} – ${fmt(b)}` });
  if (period?.startsWith('fy:')) {
    const year = Number(period.slice(3));
    if (Number.isFinite(year)) {
      const r = fyRange(year, startMonth);
      return span(r.from, r.to, `${fyLabel(year, startMonth)} (${fmt(r.from)} – ${fmt(r.to)})`);
    }
  }
  switch (period) {
    case PERIOD_PRESETS.THIS_MONTH:
      return span(today.startOf('month'), today.endOf('month'), today.format('MMMM YYYY'));
    case PERIOD_PRESETS.LAST_MONTH: {
      const m = today.subtract(1, 'month');
      return span(m.startOf('month'), m.endOf('month'), m.format('MMMM YYYY'));
    }
    case PERIOD_PRESETS.LAST_FY: {
      const r = fyRange(fyStartYear(today, startMonth) - 1, startMonth);
      return span(r.from, r.to, `${fyLabel(fyStartYear(today, startMonth) - 1, startMonth)} (${fmt(r.from)} – ${fmt(r.to)})`);
    }
    case PERIOD_PRESETS.CUSTOM: {
      const f = from ? appWall(from) : null;
      const t = to ? appWall(to) : null;
      const validF = f?.isValid() ? f.startOf('day') : null;
      const validT = t?.isValid() ? t.endOf('day') : null;
      let label = 'All dates';
      if (validF && validT) label = `${fmt(validF)} – ${fmt(validT)}`;
      else if (validF) label = `From ${fmt(validF)}`;
      else if (validT) label = `Up to ${fmt(validT)}`;
      return { from: validF?.toISOString(), to: validT?.toISOString(), label };
    }
    case PERIOD_PRESETS.ALL:
      return { from: undefined, to: undefined, label: 'All dates' };
    case PERIOD_PRESETS.THIS_FY:
    default: {
      const r = fyRange(fyStartYear(today, startMonth), startMonth);
      return span(r.from, r.to, `${fyLabel(fyStartYear(today, startMonth), startMonth)} (${fmt(r.from)} – ${fmt(r.to)})`);
    }
  }
}

// Columns

/**
 * Every column a detailed ledger can show. `default` lists the ledger types that show it unless the
 * owner changes it; `only` limits a column to some ledger types.
 */
export const COLUMN_DEFS = [
  { key: 'date', label: 'Date', required: true },
  { key: 'type', label: 'Type' },
  { key: 'ref', label: 'Ref. no.', default: 'all' },
  { key: 'particulars', label: 'Particulars', required: true },
  { key: 'party', label: 'Party', default: ['cash', 'bank', 'sales', 'purchase', 'stock'], only: ['cash', 'bank', 'sales', 'purchase', 'stock', 'outstanding'] },
  { key: 'mode', label: 'Mode', default: ['customer', 'supplier', 'cash', 'bank', 'advance'], only: ['customer', 'supplier', 'cash', 'bank', 'advance'] },
  { key: 'debit', label: 'Debit', amount: true, required: true },
  { key: 'credit', label: 'Credit', amount: true, required: true },
  { key: 'balance', label: 'Balance', amount: true, default: 'all' },
  { key: 'age', label: 'Age (days)', default: ['outstanding'], only: ['outstanding'] },
  { key: 'note', label: 'Note' },
  { key: 'by', label: 'Entered by', only: ['customer', 'supplier', 'cash', 'bank', 'stock', 'advance'] },
];

export const columnsFor = (type) => COLUMN_DEFS.filter((c) => !c.only || c.only.includes(type));

export function defaultColumns(type) {
  return columnsFor(type)
    .filter((c) => c.required || c.default === 'all' || (Array.isArray(c.default) && c.default.includes(type)))
    .map((c) => c.key);
}

/** Column definitions to show, in their fixed order, with debit/credit/balance named by the ledger. */
export function visibleColumns(type, selected, report) {
  const names = report?.columns ?? {};
  return columnsFor(type)
    .filter((c) => c.required || selected.includes(c.key))
    .map((c) => (names[c.key] ? { ...c, label: names[c.key] } : c));
}

// Values

const MODE_FALLBACK = { cash: 'Cash', upi: 'UPI', card: 'Card', bank: 'Bank transfer', advance: 'Advance', adjustment: 'Adjustment' };

export const modeLabel = (report, mode) => (mode ? report?.modeLabels?.[mode] ?? MODE_FALLBACK[mode] ?? mode : '');
export const typeLabel = (report, type) => report?.typeLabels?.[type] ?? type ?? '';

/** "Dr" / "Cr" side of a signed balance (empty at zero). */
export const sideOf = (value) => (Math.abs(value) < 0.005 ? '' : value > 0 ? 'Dr' : 'Cr');

/** Screen text of an amount column: currency for money, a plain number for quantities. */
export function formatValue(value, unit, { blankZero = false } = {}) {
  const v = Number(value) || 0;
  if (blankZero && Math.abs(v) < 0.0005) return '';
  return unit === 'qty' ? formatQty(v) : formatCurrency(v);
}

/** Balance with its side, e.g. "₹1,200.00 Dr" (quantities are signed numbers). */
export function formatBalance(value, unit, { plain = false } = {}) {
  const v = Number(value) || 0;
  if (unit === 'qty') return formatQty(v);
  const side = sideOf(v);
  const amount = plain ? formatAmount(Math.abs(v)) : formatCurrency(Math.abs(v));
  return side ? `${amount} ${side}` : amount;
}

/** Plain number for printed tables ("12,500.00"); quantities keep up to 3 decimals. */
export const formatPlain = (value, unit, { blankZero = false } = {}) => {
  const v = Number(value) || 0;
  if (blankZero && Math.abs(v) < 0.0005) return '';
  return unit === 'qty' ? formatQty(v) : formatAmount(v);
};

export const formatRowDate = (value) => (value ? appTime(value).format('DD MMM YYYY') : '');

/** "September 2026" from "2026-09". */
export const formatMonth = (key) => appWall(`${key}-01`).format('MMM YYYY');

/** Text of one detailed cell, as printed (PDF) or as typed in Excel for text columns. */
export function cellText(row, column, report) {
  switch (column.key) {
    case 'date':
      return formatRowDate(row.date);
    case 'type':
      return typeLabel(report, row.type);
    case 'mode':
      return modeLabel(report, row.mode);
    case 'age':
      return row.age === undefined ? '' : String(row.age);
    case 'particulars':
      return row.memo !== null && row.memo !== undefined ? `${row.particulars} (no change to balance)` : row.particulars;
    default:
      return row[column.key] ?? '';
  }
}

// Report text

/** Whether the report has an opening balance line (outstanding opens with opening balances only). */
export const hasOpening = (report) => report?.type !== 'outstanding' || report?.sections?.some((s) => s.opening);

export const isMultiSection = (report) => (report?.sections?.length ?? 0) > 1 || (report?.partyKind && !report?.party && report?.type !== 'sales' && report?.type !== 'purchase');

/** Lines that describe what the report covers, for headers of the PDF and Excel file. */
export function reportFacts(report, periodLabel) {
  const facts = [];
  if (report.partyLabel) facts.push(['Account', report.partyLabel + (report.party?.subtitle ? ` (${report.party.subtitle})` : '')]);
  facts.push(['Period', report.asOfToday ? `${periodLabel} · balances as of today` : periodLabel]);
  if (report.filters?.typeLabels?.length) facts.push(['Transactions', report.filters.typeLabels.join(', ')]);
  if (report.filters?.modeLabels?.length) facts.push(['Payment modes', report.filters.modeLabels.join(', ')]);
  if (report.period?.openingSince) facts.push(['Opening from', `Start of financial year (${formatRowDate(report.period.openingSince)})`]);
  return facts;
}

export const AGING_COLUMNS = [
  { key: 'd0_30', label: '0–30 days' },
  { key: 'd31_60', label: '31–60 days' },
  { key: 'd61_90', label: '61–90 days' },
  { key: 'd90_plus', label: 'Over 90 days' },
];

/** "Customer Ledger - Ramesh Kulkarni - FY 2026-27" */
export function ledgerFileBase(report, periodLabel) {
  const period = periodLabel.replace(/\s*\(.*\)$/, '');
  const view = report.view === 'summary' ? ' Summary' : '';
  return safeFileName(`${report.title}${view} - ${report.partyLabel || 'All'} - ${period}`).slice(0, 150);
}
