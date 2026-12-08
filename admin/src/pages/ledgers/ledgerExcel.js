import { buildXlsx, cellRef, colName } from '../../utils/xlsxWriter';
import { appTime, now } from '../../utils/appTime';
import {
  AGING_COLUMNS, cellText, formatMonth, hasOpening, isMultiSection, reportFacts, sideOf, visibleColumns,
} from './ledgerFormat';

/** Excel serial date of an instant, as the wall-clock time in the app timezone. */
function excelDate(value) {
  const t = appTime(value);
  const utc = Date.UTC(t.year(), t.month(), t.date(), t.hour(), t.minute(), t.second());
  return utc / 86_400_000 + 25_569;
}

/** Quantity styles: whole numbers when every quantity is whole, else three decimals. */
function qtyStyles(report) {
  const nums = report.sections.flatMap((s) => [s.opening, s.debit, s.credit, s.closing, ...(s.rows ?? []).flatMap((r) => [r.debit, r.credit, r.balance])]);
  const dec = nums.some((v) => !Number.isInteger(Number(v) || 0));
  return dec ? { n: 'qtyDec', bold: 'qtyDecBold', fill: 'qtyDecBoldFill' } : { n: 'qty', bold: 'qtyBold', fill: 'qtyBoldFill' };
}

const WIDTHS = { account: 28, date: 13, type: 18, ref: 17, particulars: 48, party: 26, mode: 13, debit: 15, credit: 15, balance: 16, side: 7, age: 10, note: 30, by: 16 };

/** Title block above a table: business, report, period and filters. Returns the rows. */
function titleRows(report, business, periodLabel) {
  const rows = [
    [{ v: business?.siteName || 'Ledger', s: 'title' }],
    [{ v: `${report.title}${report.view === 'summary' ? ' (Summary)' : ''}`, s: 'bold' }],
  ];
  for (const [label, value] of reportFacts(report, periodLabel)) rows.push([{ v: `${label}: ${value}`, s: 'muted' }]);
  rows.push([{ v: `Generated ${now().format('DD MMM YYYY, hh:mm A')}`, s: 'muted' }]);
  rows.push([]);
  return rows;
}

/**
 * Detailed sheet: one row per entry, with the account on every row so it can be filtered.
 * Opening and closing lines carry only a balance, so SUBTOTAL of debit/credit stays the entries' sum.
 */
function detailedSheet(report, { business, periodLabel, columns }) {
  const qty = report.unit === 'qty';
  const multi = isMultiSection(report);
  const cols = visibleColumns(report.type, columns, report);
  // Spreadsheet columns: account (multi), the chosen columns, and the Dr/Cr side after the balance.
  const layout = [];
  if (multi) layout.push({ key: 'account', label: report.partyKind === 'product' ? 'Product' : 'Account' });
  for (const c of cols) {
    layout.push(c.key === 'balance' && !qty ? { ...c, label: `${c.label} (+Dr / -Cr)` } : c);
    if (c.key === 'balance' && !qty) layout.push({ key: 'side', label: 'Dr/Cr' });
  }

  const rows = titleRows(report, business, periodLabel);
  const headerRow = rows.length;
  rows.push(layout.map((c) => ({ v: c.label, s: 'header' })));

  const Q = qtyStyles(report);
  const numberStyle = qty ? Q.n : 'money';
  const boldNumber = qty ? Q.fill : 'moneyBoldFill';
  const balanceLine = (section, label, value, date) =>
    layout.map((c) => {
      switch (c.key) {
        case 'account': return { v: section.name, s: 'boldFill' };
        case 'date': return date ? { v: excelDate(date), s: 'date' } : { v: '', s: 'boldFill' };
        case 'particulars': return { v: label, s: 'boldFill' };
        case 'balance': return { v: value, s: boldNumber };
        case 'side': return { v: sideOf(value), s: 'boldFill' };
        default: return { v: '', s: 'boldFill' };
      }
    });

  const opening = hasOpening(report);
  for (const section of report.sections) {
    if (opening) rows.push(balanceLine(section, 'Opening balance', section.opening, report.period?.from));
    for (const r of section.rows ?? []) {
      rows.push(layout.map((c) => {
        switch (c.key) {
          case 'account': return section.name;
          case 'date': return { v: excelDate(r.date), s: 'date' };
          case 'debit': return r.debit ? { v: r.debit, s: numberStyle } : null;
          case 'credit': return r.credit ? { v: r.credit, s: numberStyle } : null;
          case 'balance': return { v: r.balance, s: numberStyle };
          case 'side': return sideOf(r.balance);
          case 'age': return r.age === undefined ? null : { v: r.age, s: 'int' };
          default: return cellText(r, c, report);
        }
      }));
    }
    rows.push(balanceLine(section, 'Closing balance', section.closing, report.period?.to));
  }

  const firstData = headerRow + 1;
  const lastData = rows.length - 1;
  // Totals follow the AutoFilter: SUBTOTAL(109, …) sums only the rows left visible.
  const totals = layout.map((c, i) => {
    if (c.key === 'debit' || c.key === 'credit') {
      return lastData >= firstData
        ? { f: `SUBTOTAL(109,${cellRef(i, firstData)}:${cellRef(i, lastData)})`, s: qty ? Q.bold : 'moneyBold' }
        : { v: 0, s: qty ? Q.bold : 'moneyBold' };
    }
    return i === 0 ? { v: 'Total of visible rows', s: 'bold' } : null;
  });
  rows.push([], totals);

  return {
    name: 'Ledger',
    rows,
    widths: layout.map((c) => WIDTHS[c.key] ?? 14),
    autoFilter: `A${headerRow + 1}:${colName(layout.length - 1)}${Math.max(lastData, headerRow + 1) + 1}`,
    freezeRow: headerRow + 1,
  };
}

/** One row per account (or per month for a single account) with opening, debit, credit and closing. */
function summarySheet(report, { business, periodLabel }) {
  const qty = report.unit === 'qty';
  const multi = isMultiSection(report);
  const names = report.columns ?? {};
  const outstanding = report.type === 'outstanding';
  const layout = [
    { key: 'name', label: multi ? (report.partyKind === 'product' ? 'Product' : 'Account') : 'Month', width: 30 },
    ...(multi ? [{ key: 'subtitle', label: 'Details', width: 22 }] : []),
    { key: 'opening', label: 'Opening', num: true },
    { key: 'debit', label: names.debit ?? 'Debit', num: true, sum: true },
    { key: 'credit', label: names.credit ?? 'Credit', num: true, sum: true },
    { key: 'closing', label: qty ? 'Closing' : 'Closing (+Dr / -Cr)', num: true },
    ...(qty ? [] : [{ key: 'side', label: 'Dr/Cr', width: 7 }]),
    { key: 'count', label: 'Entries', int: true, sum: true, width: 10 },
    ...(outstanding ? AGING_COLUMNS.map((a) => ({ ...a, num: true, sum: true, aging: true })) : []),
  ];

  const lines = multi
    ? report.sections.map((s) => ({ ...s }))
    : (report.sections[0]?.periods ?? []).map((p) => ({ ...p, name: formatMonth(p.month) }));

  const rows = titleRows(report, business, periodLabel);
  const headerRow = rows.length;
  rows.push(layout.map((c) => ({ v: c.label, s: 'header' })));
  const Q = qtyStyles(report);
  const numberStyle = qty ? Q.n : 'money';
  for (const line of lines) {
    rows.push(layout.map((c) => {
      if (c.key === 'side') return sideOf(line.closing);
      if (c.aging) return { v: line.aging?.[c.key] ?? 0, s: 'money' };
      if (c.int) return { v: line.count ?? 0, s: 'int' };
      if (c.num) return { v: line[c.key] ?? 0, s: numberStyle };
      return line[c.key] ?? '';
    }));
  }
  const firstData = headerRow + 1;
  const lastData = rows.length - 1;
  const total = report.totals;
  const totals = layout.map((c, i) => {
    const style = c.int ? 'bold' : qty ? Q.bold : 'moneyBold';
    if (c.key === 'opening') return { v: multi ? total.opening : lines[0]?.opening ?? total.opening, s: style };
    if (c.key === 'closing') return { v: total.closing, s: style };
    if (c.key === 'side') return { v: sideOf(total.closing), s: 'bold' };
    if (c.sum && lastData >= firstData) return { f: `SUBTOTAL(109,${cellRef(i, firstData)}:${cellRef(i, lastData)})`, s: style };
    if (c.sum) return { v: 0, s: style };
    return i === 0 ? { v: 'Total', s: 'bold' } : null;
  });
  rows.push(totals);

  return {
    name: 'Summary',
    rows,
    widths: layout.map((c) => c.width ?? 16),
    autoFilter: `A${headerRow + 1}:${colName(layout.length - 1)}${Math.max(lastData, headerRow + 1) + 1}`,
    freezeRow: headerRow + 1,
  };
}

/** The report as an .xlsx Blob: the detailed sheet (when detailed) and always a summary sheet. */
export function buildLedgerWorkbook(report, { business, periodLabel, columns }) {
  const sheets = [];
  if (report.view === 'detailed') sheets.push(detailedSheet(report, { business, periodLabel, columns }));
  sheets.push(summarySheet(report, { business, periodLabel }));
  return buildXlsx(sheets, { title: report.title, creator: business?.siteName || '' });
}
