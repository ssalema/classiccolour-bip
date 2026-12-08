import { now } from '../../utils/appTime';
import {
  AGING_COLUMNS, cellText, formatBalance, formatMonth, formatPlain, formatRowDate, hasOpening, isMultiSection, reportFacts,
  visibleColumns,
} from './ledgerFormat';

/**
 * Printable ledger PDF drawn as vector text with jsPDF: crisp at any zoom, searchable, small.
 * A4 with the business header and logo on the first page, a compact header on the rest,
 * table headers repeated on every page and "Page X of Y" in every footer.
 */

const NAVY = [30, 58, 95];
const INK = [22, 33, 46];
const MUTED = [91, 102, 117];
const RULE = [210, 216, 224];
const ZEBRA = [247, 249, 251];
const BAND = [236, 241, 247];

const MARGIN = 12;
const TOP = 12;
const BOTTOM = 16;
const PT = 0.3528; // mm per point
const PAD_X = 1.6;
const PAD_Y = 1.3;

/** The built-in PDF fonts cover Latin-1 only: map the few symbols the app uses, replace the rest. */
const pdfText = (value) =>
  String(value ?? '')
    .replace(/₹\s?/g, 'Rs. ')
    .replace(/→/g, '->')
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/[^\u0000-ÿ–—•…]/g, '?');

/** Logo as a PNG data URL (via canvas, so any image type works), or null when it can't be loaded. */
async function loadLogo(url) {
  if (!url) return null;
  try {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('timeout')), 8000);
      img.onload = () => {
        clearTimeout(timer);
        resolve();
      };
      img.onerror = () => {
        clearTimeout(timer);
        reject(new Error('logo'));
      };
      img.src = url;
    });
    const scale = Math.min(1, 240 / (img.naturalHeight || 240));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
    canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
    return { data: canvas.toDataURL('image/png'), w: canvas.width, h: canvas.height };
  } catch {
    return null;
  }
}

// Base widths in mm; 0 = shares the space left over.
const BASE_WIDTH = { date: 19, type: 24, ref: 24, particulars: 0, party: 32, mode: 22, debit: 23, credit: 23, balance: 28, age: 12, note: 0, by: 20 };
const FLEX = { particulars: 1, note: 0.6 };

function fitColumns(columns, available) {
  const fixed = columns.reduce((s, c) => s + (BASE_WIDTH[c.key] || 0), 0);
  const shares = columns.reduce((s, c) => s + (FLEX[c.key] || (BASE_WIDTH[c.key] ? 0 : 1)), 0) || 1;
  const minFlex = 34;
  let scale = 1;
  if (available - fixed < minFlex * shares) scale = Math.max(0.6, (available - minFlex * shares) / fixed);
  const left = available - fixed * scale;
  return columns.map((c) => ({
    ...c,
    width: BASE_WIDTH[c.key] ? BASE_WIDTH[c.key] * scale : (left * (FLEX[c.key] || 1)) / shares,
    align: c.amount || c.key === 'age' ? 'right' : 'left',
  }));
}

/**
 * Builds the ledger PDF. options: { orientation: 'auto'|'portrait'|'landscape', showBusiness, newPagePerAccount }
 * Returns a jsPDF document.
 */
export async function buildLedgerPdf(report, { business, logoUrl, periodLabel, columns, options = {} }) {
  const { jsPDF } = await import('jspdf');
  const unit = report.unit;
  const detailed = report.view === 'detailed';
  const multi = isMultiSection(report);
  const outstanding = report.type === 'outstanding';
  const detailCols = visibleColumns(report.type, columns, report);
  const wide = detailed ? detailCols.length > 7 || detailCols.some((c) => c.key === 'note') : outstanding;
  const orientation = options.orientation && options.orientation !== 'auto' ? options.orientation : wide ? 'landscape' : 'portrait';

  const pdf = new jsPDF({ unit: 'mm', format: 'a4', orientation, compress: true });
  const W = pdf.internal.pageSize.getWidth();
  const H = pdf.internal.pageSize.getHeight();
  const inner = W - MARGIN * 2;
  const siteName = business?.siteName || 'Ledger';
  const generated = now().format('DD MMM YYYY, hh:mm A');
  pdf.setProperties({ title: `${report.title} - ${report.partyLabel || ''}`, subject: report.title, creator: siteName });

  const font = (size, style = 'normal', color = INK) => {
    pdf.setFont('helvetica', style);
    pdf.setFontSize(size);
    pdf.setTextColor(...color);
  };
  const text = (value, x, y, opts) => pdf.text(pdfText(value), x, y, opts);
  const lineH = (size) => size * PT * 1.22;

  let y = TOP;
  let repeatHeader = null;

  // Page furniture

  function compactHeader() {
    font(9, 'bold', NAVY);
    text(siteName, MARGIN, TOP + 3);
    font(8, 'normal', MUTED);
    text(`${report.title}${report.partyLabel ? ` · ${report.partyLabel}` : ''}`, W - MARGIN, TOP + 3, { align: 'right' });
    pdf.setDrawColor(...RULE);
    pdf.setLineWidth(0.3);
    pdf.line(MARGIN, TOP + 5.5, W - MARGIN, TOP + 5.5);
    y = TOP + 9;
  }

  function newPage() {
    pdf.addPage();
    compactHeader();
    if (repeatHeader) repeatHeader();
  }

  const ensure = (height) => {
    if (y + height > H - BOTTOM) newPage();
  };

  async function firstHeader() {
    let leftBottom = TOP;
    let textX = MARGIN;
    if (options.showBusiness !== false) {
      const logo = await loadLogo(logoUrl);
      if (logo) {
        const h = 16;
        const w = Math.min(40, (logo.w / logo.h) * h);
        pdf.addImage(logo.data, 'PNG', MARGIN, TOP, w, h, undefined, 'FAST');
        textX = MARGIN + w + 4;
        leftBottom = TOP + h;
      }
      const leftWidth = inner * 0.55 - (textX - MARGIN);
      let ly = TOP + 4.5;
      font(14, 'bold', NAVY);
      text(siteName, textX, ly);
      ly += 5;
      font(7.5, 'normal', MUTED);
      const details = [
        business?.address,
        (business?.contactNumbers ?? []).filter(Boolean).join(', '),
        [business?.email, business?.gstin ? `GSTIN: ${business.gstin}` : ''].filter(Boolean).join('   '),
      ].filter(Boolean);
      for (const d of details) {
        for (const l of pdf.splitTextToSize(pdfText(d), leftWidth)) {
          text(l, textX, ly);
          ly += lineH(7.5);
        }
      }
      leftBottom = Math.max(leftBottom, ly);
    }

    // Report block on the right.
    let ry = TOP + 4.5;
    font(13, 'bold', INK);
    text(`${report.title}${report.view === 'summary' ? ' (Summary)' : ''}`, W - MARGIN, ry, { align: 'right' });
    ry += 5.2;
    font(8, 'normal', MUTED);
    for (const [label, value] of reportFacts(report, periodLabel).slice(0, 2)) {
      for (const l of pdf.splitTextToSize(pdfText(`${label}: ${value}`), inner * 0.45)) {
        text(l, W - MARGIN, ry, { align: 'right' });
        ry += lineH(8);
      }
    }
    text(`Generated: ${generated}`, W - MARGIN, ry, { align: 'right' });
    ry += lineH(8);

    y = Math.max(leftBottom, ry) + 2;
    pdf.setDrawColor(...NAVY);
    pdf.setLineWidth(0.5);
    pdf.line(MARGIN, y, W - MARGIN, y);
    y += 4;

    const extraFacts = reportFacts(report, periodLabel).slice(2);
    if (extraFacts.length) {
      font(7.5, 'normal', MUTED);
      for (const [label, value] of extraFacts) {
        for (const l of pdf.splitTextToSize(pdfText(`${label}: ${value}`), inner)) {
          text(l, MARGIN, y);
          y += lineH(7.5);
        }
      }
      y += 1.5;
    }

    // Totals at a glance.
    const names = report.columns ?? {};
    const boxes = [
      [outstanding ? 'Opening dues' : 'Opening balance', formatBalance(report.totals.opening, unit, { plain: true })],
      [`Total ${(names.debit ?? 'Debit').toLowerCase()}`, formatPlain(report.totals.debit, unit)],
      [`Total ${(names.credit ?? 'Credit').toLowerCase()}`, formatPlain(report.totals.credit, unit)],
      [outstanding ? 'Total pending' : 'Closing balance', formatBalance(report.totals.closing, unit, { plain: true })],
    ];
    const gap = 3;
    const bw = (inner - gap * 3) / 4;
    boxes.forEach(([label, value], i) => {
      const x = MARGIN + i * (bw + gap);
      pdf.setFillColor(...BAND);
      pdf.roundedRect(x, y, bw, 13, 1.5, 1.5, 'F');
      font(7, 'normal', MUTED);
      text(label, x + 3, y + 4.6);
      font(10.5, 'bold', i === 3 ? NAVY : INK);
      text(value, x + 3, y + 10);
    });
    y += 16;

    font(7, 'italic', MUTED);
    const notes = [];
    if (unit === 'money') notes.push('Amounts in Indian Rupees (INR). Dr = debit balance, Cr = credit balance.');
    else notes.push('Quantities in stock units.');
    if (report.asOfToday) notes.push('Pending amounts are as of today.');
    text(notes.join(' '), MARGIN, y);
    y += 4;

    if (outstanding && report.aging) {
      font(7.5, 'normal', INK);
      text(`Ageing of pending amount — ${AGING_COLUMNS.map((a) => `${a.label}: ${formatPlain(report.aging[a.key], unit)}`).join('   ·   ')}`, MARGIN, y);
      y += 5;
    }
  }

  // Tables

  function drawRow(cols, cells, { bold = false, italic = false, fill = null, color = INK, size = 7.5, rule = false } = {}) {
    const style = bold ? 'bold' : italic ? 'italic' : 'normal';
    font(size, style, color);
    const lines = cols.map((c, i) => {
      const value = pdfText(cells[i] ?? '');
      return c.align === 'right' ? [value] : pdf.splitTextToSize(value, Math.max(4, c.width - PAD_X * 2));
    });
    const height = Math.max(...lines.map((l) => l.length)) * lineH(size) + PAD_Y * 2;
    ensure(height);
    if (fill) {
      pdf.setFillColor(...fill);
      pdf.rect(MARGIN, y, inner, height, 'F');
    }
    if (rule) {
      pdf.setDrawColor(...RULE);
      pdf.setLineWidth(0.3);
      pdf.line(MARGIN, y, W - MARGIN, y);
    }
    font(size, style, color);
    let x = MARGIN;
    cols.forEach((c, i) => {
      const baseline = y + PAD_Y + size * PT * 0.95;
      lines[i].forEach((l, li) => {
        const ly = baseline + li * lineH(size);
        if (c.align === 'right') text(l, x + c.width - PAD_X, ly, { align: 'right' });
        else text(l, x + PAD_X, ly);
      });
      x += c.width;
    });
    y += height;
  }

  function tableHeader(cols) {
    const draw = () => {
      const size = 7.5;
      const height = lineH(size) + PAD_Y * 2 + 0.6;
      pdf.setFillColor(...NAVY);
      pdf.rect(MARGIN, y, inner, height, 'F');
      font(size, 'bold', [255, 255, 255]);
      let x = MARGIN;
      for (const c of cols) {
        const baseline = y + PAD_Y + 0.3 + size * PT * 0.95;
        if (c.align === 'right') text(c.label, x + c.width - PAD_X, baseline, { align: 'right' });
        else text(c.label, x + PAD_X, baseline);
        x += c.width;
      }
      y += height;
    };
    return draw;
  }

  const startTable = (cols, minRows = 2) => {
    const header = tableHeader(cols);
    ensure(lineH(7.5) * (minRows + 1) + PAD_Y * 2 * (minRows + 1));
    header();
    repeatHeader = header;
  };
  const endTable = () => {
    pdf.setDrawColor(...RULE);
    pdf.setLineWidth(0.3);
    pdf.line(MARGIN, y, W - MARGIN, y);
    repeatHeader = null;
  };

  function sectionBand(section) {
    ensure(9 + 20);
    pdf.setFillColor(...BAND);
    pdf.rect(MARGIN, y, inner, 7.5, 'F');
    pdf.setFillColor(...NAVY);
    pdf.rect(MARGIN, y, 1.2, 7.5, 'F');
    font(9.5, 'bold', INK);
    const name = pdfText(section.name);
    text(name, MARGIN + 3.5, y + 5);
    if (section.subtitle) {
      const nameW = pdf.getTextWidth(name);
      font(7.5, 'normal', MUTED);
      text(section.subtitle, MARGIN + 3.5 + nameW + 3, y + 5);
    }
    font(8, 'bold', NAVY);
    text(`Closing: ${formatBalance(section.closing, unit, { plain: true })}`, W - MARGIN - 2, y + 5, { align: 'right' });
    y += 9;
  }

  function detailedBody() {
    const cols = fitColumns(detailCols, inner);
    const at = (key) => cols.findIndex((c) => c.key === key);
    const blankRow = () => cols.map(() => '');
    const opening = hasOpening(report);

    report.sections.forEach((section, index) => {
      if (index > 0 && options.newPagePerAccount) newPage();
      if (multi || report.sections.length > 1) sectionBand(section);
      startTable(cols);

      if (opening) {
        const cells = blankRow();
        if (at('date') >= 0) cells[at('date')] = formatRowDate(report.period?.from);
        cells[at('particulars')] = outstanding ? 'Opening dues' : 'Opening balance';
        if (at('balance') >= 0) cells[at('balance')] = formatBalance(section.opening, unit, { plain: true });
        drawRow(cols, cells, { bold: true, fill: BAND });
      }

      (section.rows ?? []).forEach((row, i) => {
        const memo = row.memo !== null && row.memo !== undefined;
        const cells = cols.map((c) => {
          if (c.key === 'debit' || c.key === 'credit') return formatPlain(row[c.key], unit, { blankZero: true });
          if (c.key === 'balance') return formatBalance(row.balance, unit, { plain: true });
          return cellText(row, c, report);
        });
        drawRow(cols, cells, { fill: i % 2 ? ZEBRA : null, italic: memo, color: memo ? MUTED : INK });
      });
      if (section.rowsOmitted) {
        const cells = blankRow();
        cells[at('particulars')] = `${section.rowsOmitted} more entries not listed (report too large). Narrow the period or pick one account.`;
        drawRow(cols, cells, { italic: true, color: MUTED });
      }
      if (!section.rows?.length && !section.rowsOmitted) {
        const cells = blankRow();
        cells[at('particulars')] = 'No entries in this period';
        drawRow(cols, cells, { italic: true, color: MUTED });
      }

      const total = blankRow();
      total[at('particulars')] = 'Total';
      total[at('debit')] = formatPlain(section.debit, unit);
      total[at('credit')] = formatPlain(section.credit, unit);
      drawRow(cols, total, { bold: true, rule: true });

      const closing = blankRow();
      if (at('date') >= 0 && report.period?.to) closing[at('date')] = formatRowDate(report.period.to);
      closing[at('particulars')] = outstanding ? 'Total pending' : 'Closing balance';
      if (at('balance') >= 0) closing[at('balance')] = formatBalance(section.closing, unit, { plain: true });
      else closing[at('credit')] = formatBalance(section.closing, unit, { plain: true });
      drawRow(cols, closing, { bold: true, fill: BAND, color: NAVY });
      endTable();
      y += 5;
    });
  }

  function summaryBody() {
    const names = report.columns ?? {};
    const lines = multi
      ? report.sections
      : (report.sections[0]?.periods ?? []).map((p) => ({ ...p, name: formatMonth(p.month), subtitle: '' }));
    const spec = [
      { key: 'name', label: multi ? (report.partyKind === 'product' ? 'Product' : 'Account') : 'Month' },
      { key: 'opening', label: outstanding ? 'Opening dues' : 'Opening', amount: true },
      { key: 'debit', label: names.debit ?? 'Debit', amount: true },
      { key: 'credit', label: names.credit ?? 'Credit', amount: true },
      { key: 'closing', label: outstanding ? 'Pending' : 'Closing', amount: true },
      ...(outstanding ? AGING_COLUMNS.map((a) => ({ ...a, amount: true, aging: true })) : []),
      { key: 'count', label: 'Entries', amount: true },
    ];
    const widths = { name: 0, opening: 27, debit: 27, credit: 27, closing: 30, count: 15, d0_30: 22, d31_60: 22, d61_90: 22, d90_plus: 22 };
    const fixed = spec.reduce((s, c) => s + (widths[c.key] || 0), 0);
    const cols = spec.map((c) => ({ ...c, width: widths[c.key] || Math.max(30, inner - fixed), align: c.amount ? 'right' : 'left' }));
    startTable(cols);
    const cellsOf = (line) =>
      cols.map((c) => {
        if (c.key === 'name') return line.subtitle ? `${line.name}\n${line.subtitle}` : line.name;
        if (c.key === 'count') return String(line.count ?? '');
        if (c.aging) return formatPlain(line.aging?.[c.key] ?? 0, unit, { blankZero: true });
        if (c.key === 'opening' || c.key === 'closing') return formatBalance(line[c.key], unit, { plain: true });
        return formatPlain(line[c.key], unit);
      });
    lines.forEach((line, i) => drawRow(cols, cellsOf(line), { fill: i % 2 ? ZEBRA : null }));
    if (!lines.length) drawRow(cols, cols.map((c, i) => (i === 0 ? 'No entries in this period' : '')), { italic: true, color: MUTED });
    const t = report.totals;
    const totals = {
      name: 'Total',
      opening: multi ? t.opening : lines[0]?.opening ?? t.opening,
      debit: t.debit,
      credit: t.credit,
      closing: t.closing,
      count: lines.reduce((s, l) => s + (l.count ?? 0), 0),
      aging: report.aging,
    };
    drawRow(cols, cellsOf(totals), { bold: true, fill: BAND, color: NAVY, rule: true });
    endTable();
  }

  await firstHeader();
  if (detailed) detailedBody();
  else summaryBody();

  if (report.truncated) {
    ensure(8);
    font(7.5, 'italic', MUTED);
    text('Some entries were left out because the report is very large. Totals and balances include every entry.', MARGIN, y + 3);
  }

  // Footer on every page, now that the page count is known.
  const pages = pdf.internal.getNumberOfPages();
  for (let p = 1; p <= pages; p += 1) {
    pdf.setPage(p);
    pdf.setDrawColor(...RULE);
    pdf.setLineWidth(0.3);
    pdf.line(MARGIN, H - 10, W - MARGIN, H - 10);
    font(7, 'normal', MUTED);
    text(`${siteName} · ${report.title} · Generated ${generated}`, MARGIN, H - 6);
    text(`Page ${p} of ${pages}`, W - MARGIN, H - 6, { align: 'right' });
  }
  return pdf;
}

// Delivery

export function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.rel = 'noopener';
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/** Phones, tablets and Safari can't print a PDF from a hidden frame: they open it instead. */
export function canPrintInFrame() {
  const ua = navigator.userAgent || '';
  if (navigator.userAgentData?.mobile) return false;
  if (/Android|iPhone|iPad|iPod|Mobile/i.test(ua)) return false;
  if (/Macintosh/i.test(ua) && navigator.maxTouchPoints > 1) return false;
  if (/Safari/i.test(ua) && !/Chrome|Chromium|Edg|OPR|Firefox/i.test(ua)) return false;
  return true;
}

/** Opens the PDF in a new tab; downloads it when pop-ups are blocked. */
export function openPdf(blob, filename) {
  const url = URL.createObjectURL(blob);
  const win = window.open(url, '_blank');
  if (!win) downloadBlob(blob, filename);
  setTimeout(() => URL.revokeObjectURL(url), 10 * 60_000);
}

/** Prints the PDF: through a hidden frame on desktop, by opening it elsewhere. */
export async function printPdf(blob, filename) {
  if (!canPrintInFrame()) {
    openPdf(blob, filename);
    return;
  }
  const url = URL.createObjectURL(blob);
  const iframe = document.createElement('iframe');
  iframe.setAttribute('aria-hidden', 'true');
  iframe.style.cssText = 'position:fixed;right:0;bottom:0;width:1px;height:1px;border:0;opacity:0;';
  const loaded = new Promise((resolve) => {
    iframe.addEventListener('load', resolve, { once: true });
    setTimeout(resolve, 4000);
  });
  iframe.src = url;
  document.body.appendChild(iframe);
  await loaded;
  try {
    iframe.contentWindow.focus();
    iframe.contentWindow.print();
  } catch {
    openPdf(blob, filename);
  }
  setTimeout(() => {
    iframe.remove();
    URL.revokeObjectURL(url);
  }, 60_000);
}
