import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import billCss from '../../styles/bill.css?raw';
import { BillSheet } from './BillTemplate';
import { safeFileName } from '../../utils/format';

/** jsPDF and html2canvas are normally supplied by useBillActions.js; imported here only as a fallback. */
let libraries = null;
export function provideLibraries({ jsPDF, html2canvas }) {
  libraries = { jsPDF, html2canvas };
}
async function getLibraries() {
  if (!libraries) {
    const [pdfModule, canvasModule] = await Promise.all([import('jspdf'), import('html2canvas-pro')]);
    libraries = { jsPDF: pdfModule.jsPDF, html2canvas: canvasModule.default };
  }
  return libraries;
}

const A5 = { width: 148, height: 210 };
const PX_PER_MM = 96 / 25.4;
const A5_WIDTH_PX = Math.round(A5.width * PX_PER_MM); // 559px
const A5_HEIGHT_PX = Math.round(A5.height * PX_PER_MM); // 794px

// Fixed render scale so the PDF looks the same on every device. A5 is small, so 3× stays sharp.
const RENDER_SCALE = 3;
// Conservative canvas ceilings: older iOS caps a canvas at 4096px per side / ~16.7M px.
const MAX_CANVAS_SIDE = 4096;
const MAX_CANVAS_AREA = 16_000_000;
const JPEG_QUALITY = 0.92;

const releaseCanvas = (canvas) => {
  canvas.width = 0;
  canvas.height = 0;
};

/** "Bill CC-26-27-0001 Ramesh Kulkarni" */
export const billFileBase = (bill) =>
  safeFileName(`Bill ${String(bill.billNo || 'draft').replace(/\//g, '-')} ${bill.customerName || ''}`);

/** Phones/tablets: their print engines ignore `@page` margins and add headers, so they get images or a PDF. */
function isMobilePlatform() {
  const ua = navigator.userAgent || '';
  if (navigator.userAgentData?.mobile) return true;
  if (/Android|iPhone|iPad|iPod|Mobile|SamsungBrowser|Silk|Kindle/i.test(ua)) return true;
  if (/Macintosh/i.test(ua) && navigator.maxTouchPoints > 1) return true;
  try {
    return window.matchMedia('(pointer: coarse)').matches && !window.matchMedia('(any-pointer: fine)').matches;
  } catch {
    return false;
  }
}

function isIOS() {
  const ua = navigator.userAgent || '';
  return /iPhone|iPad|iPod/i.test(ua) || (/Macintosh/i.test(ua) && navigator.maxTouchPoints > 1);
}

function isDesktopSafari() {
  const ua = navigator.userAgent || '';
  return /Macintosh/i.test(ua) && /Safari/i.test(ua) && !/Chrome|Chromium|CriOS|FxiOS|Firefox|Edg|OPR/i.test(ua) && !isIOS();
}

function isStandalone() {
  if (navigator.standalone === true) return true;
  try {
    return window.matchMedia('(display-mode: standalone)').matches;
  } catch {
    return false;
  }
}

const ABSOLUTE_URL = /^([a-z][a-z0-9+.-]*:|\/|#)/i;

/** Inter @font-face rules (relative url()s made absolute) for documents built in an iframe. */
let fontFaceCss = '';
function collectFontFaceCss() {
  if (fontFaceCss) return fontFaceCss;
  const rules = [];
  for (const sheet of Array.from(document.styleSheets)) {
    try {
      const base = sheet.href || document.baseURI;
      for (const rule of Array.from(sheet.cssRules)) {
        if (!(rule instanceof CSSFontFaceRule) || !rule.cssText.includes('Inter')) continue;
        rules.push(
          rule.cssText.replace(/url\(\s*(['"]?)([^'")]+)\1\s*\)/g, (match, _q, url) =>
            ABSOLUTE_URL.test(url) ? match : `url("${new URL(url, base).href}")`,
          ),
        );
      }
    } catch {
      // Cross-origin stylesheet: cannot be read, skip it.
    }
  }
  fontFaceCss = rules.join('\n');
  return fontFaceCss;
}

/** A page exactly as tall as the paper can spill onto a blank page through rounding: leave slack. */
const PRINT_PAGE_CSS = '.bl-page { min-height: 208.5mm; break-inside: avoid; page-break-inside: avoid; }';

// The logo is inlined once per URL: html2canvas can't draw blocked cross-origin images.
const inlinedImages = new Map();
const IMAGE_TIMEOUT_MS = 8000;
async function inlineImage(url) {
  if (!url || url.startsWith('data:')) return url || '';
  if (inlinedImages.has(url)) return inlinedImages.get(url);
  const pending = (async () => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), IMAGE_TIMEOUT_MS);
    try {
      const res = await fetch(url, { mode: 'cors', credentials: 'omit', signal: controller.signal });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const blob = await res.blob();
      return await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = reject;
        reader.readAsDataURL(blob);
      });
    } catch {
      inlinedImages.delete(url);
      return controller.signal.aborted ? '' : url;
    } finally {
      clearTimeout(timer);
    }
  })();
  inlinedImages.set(url, pending);
  return pending;
}

const nextFrame = () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));

async function waitForFonts(doc = document) {
  const { fonts } = doc;
  if (!fonts) return;
  const faces = ['400 8.4pt "Inter Variable"', '600 8.4pt "Inter Variable"', '800 14pt "Inter Variable"'];
  try {
    await Promise.all(faces.map((face) => fonts.load(face, '0123456789₹')));
  } catch {
    // Font unavailable: the CSS fallback stack takes over.
  }
  try {
    await fonts.ready;
  } catch {
    /* fonts API unavailable */
  }
}

/**
 * Offscreen A5-wide iframe holding only the bill markup and CSS, so html2canvas clones a few KB.
 * The bill is laid out here for real, so its pages are split to fit before anything is captured.
 */
async function openRenderFrame(extraCss = '') {
  const iframe = document.createElement('iframe');
  iframe.setAttribute('aria-hidden', 'true');
  iframe.tabIndex = -1;
  iframe.style.cssText = `position:fixed;left:-12000px;top:0;width:${A5_WIDTH_PX}px;height:${A5_HEIGHT_PX}px;border:0;pointer-events:none;`;
  iframe.srcdoc = `<!doctype html><html><head><meta charset="utf-8">
<meta name="viewport" content="width=${A5_WIDTH_PX}">
<style>${collectFontFaceCss()}
${billCss}
html, body { margin: 0; padding: 0; width: ${A5_WIDTH_PX}px; background: #fff; -webkit-text-size-adjust: 100%; text-size-adjust: 100%; }
${extraCss}
</style></head><body><div id="doc-root"></div></body></html>`;

  const loaded = new Promise((resolve) => {
    iframe.addEventListener('load', resolve, { once: true });
  });
  document.body.appendChild(iframe);
  await loaded;

  const doc = iframe.contentDocument;
  const container = doc.getElementById('doc-root');
  const root = createRoot(container);
  await waitForFonts(doc);
  await nextFrame();

  return {
    async render(element) {
      flushSync(() => root.render(element));
      await waitForFonts(doc);
      return container.firstElementChild;
    },
    close() {
      root.unmount();
      iframe.remove();
    },
  };
}

async function rasterize(node) {
  const { html2canvas } = await getLibraries();
  const width = A5_WIDTH_PX;
  const height = Math.ceil(node.getBoundingClientRect().height) || A5_HEIGHT_PX;
  const scale = Math.min(RENDER_SCALE, MAX_CANVAS_SIDE / Math.max(width, height), Math.sqrt(MAX_CANVAS_AREA / (width * height)));
  return html2canvas(node, {
    scale,
    backgroundColor: '#ffffff',
    logging: false,
    useCORS: true,
    imageTimeout: 15_000,
    width,
    height,
    windowWidth: width,
    windowHeight: height,
    scrollX: 0,
    scrollY: 0,
    onclone: (clonedDoc) => waitForFonts(clonedDoc),
  });
}

/** Every `.bl-page` of the bill as a canvas. */
async function rasterizeBill(bill, business, logoUrl) {
  const logo = await inlineImage(logoUrl);
  const frame = await openRenderFrame();
  try {
    const root = await frame.render(<BillSheet bill={bill} business={business} logoUrl={logo} />);
    const out = [];
    for (const page of Array.from(root.querySelectorAll('.bl-page'))) out.push(await rasterize(page));
    return out;
  } finally {
    frame.close();
  }
}

function encodeJpeg(canvas) {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      async (blob) => {
        releaseCanvas(canvas);
        try {
          if (!blob) throw new Error('Could not render the bill');
          resolve(new Uint8Array(await blob.arrayBuffer()));
        } catch (error) {
          reject(error);
        }
      },
      'image/jpeg',
      JPEG_QUALITY,
    );
  });
}

/** One A5 PDF page per rendered page, scaled to fit (never sliced). */
async function buildPdf(canvases, { title, siteName }) {
  const { jsPDF } = await getLibraries();
  const pdf = new jsPDF({ unit: 'mm', format: 'a5', orientation: 'portrait', compress: true });
  pdf.setProperties({ title, subject: 'Bill', creator: siteName || 'Classic Colour' });
  let pages = 0;
  for (const canvas of canvases) {
    const fit = Math.min(A5.width / canvas.width, A5.height / canvas.height);
    const w = canvas.width * fit;
    const h = canvas.height * fit;
    const bytes = await encodeJpeg(canvas);
    if (pages > 0) pdf.addPage();
    pages += 1;
    pdf.addImage(bytes, 'JPEG', (A5.width - w) / 2, 0, w, h, `page${pages}`);
  }
  return pdf;
}

function shareableFile(blob, filename) {
  if (typeof File !== 'function') return null;
  const file = new File([blob], filename, { type: 'application/pdf' });
  return navigator.canShare?.({ files: [file] }) ? file : null;
}

async function sharePdf(file) {
  try {
    await navigator.share({ files: [file], title: file.name });
    return true;
  } catch (error) {
    if (error?.name === 'AbortError') return true;
    if (error?.name === 'NotAllowedError') return false;
    throw error;
  }
}

function openPdfTab(blob) {
  const url = URL.createObjectURL(blob);
  const win = window.open(url, '_blank');
  setTimeout(() => URL.revokeObjectURL(url), 10 * 60_000);
  return Boolean(win);
}

function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  if ('download' in link) {
    link.href = url;
    link.download = filename;
    link.rel = 'noopener';
    document.body.appendChild(link);
    link.click();
    link.remove();
  } else {
    window.open(url, '_blank', 'noopener');
  }
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/** Downloads the PDF (shares it in an installed iOS app). Returns a pending action if another tap is needed. */
async function deliverPdf(pdf, filename, { preferShare = false } = {}) {
  const blob = pdf.output('blob');
  if (preferShare) {
    const file = shareableFile(blob, filename);
    if (file) {
      try {
        if (await sharePdf(file)) return null;
        return {
          filename,
          actionLabel: 'Save PDF',
          open: async () => {
            const shown = await sharePdf(file).catch(() => false);
            if (!shown) downloadBlob(blob, filename);
          },
        };
      } catch {
        // Share failed: fall through to a download.
      }
    }
  }
  downloadBlob(blob, filename);
  return null;
}

/** Downloads the bill as "Bill CC-26-27-0001 Customer.pdf". */
export async function downloadBillPdf({ bill, business, logoUrl }) {
  const canvases = await rasterizeBill(bill, business, logoUrl);
  const pdf = await buildPdf(canvases, { title: billFileBase(bill), siteName: business?.siteName });
  return deliverPdf(pdf, `${billFileBase(bill)}.pdf`, { preferShare: isIOS() && isStandalone() });
}

/** Desktop print: A5 pages through a hidden iframe, keeping the app UI out of the printout. */
async function printViaIframe(bill, business, logoUrl) {
  const logo = await inlineImage(logoUrl);
  // Laid out offscreen at the printed page height first, so long bills are split across pages
  // the same way as the preview and PDF; static markup would skip that measuring step.
  const frame = await openRenderFrame(PRINT_PAGE_CSS);
  let markup;
  try {
    markup = (await frame.render(<BillSheet bill={bill} business={business} logoUrl={logo} />)).outerHTML;
  } finally {
    frame.close();
  }
  const html = `<!doctype html><html><head><meta charset="utf-8">
<title>${billFileBase(bill).replace(/</g, '&lt;')}</title>
<style>${collectFontFaceCss()}
${billCss}
@page { size: A5 portrait; margin: 0; }
html, body { margin: 0; padding: 0; background: #fff; -webkit-text-size-adjust: 100%; text-size-adjust: 100%; }
${PRINT_PAGE_CSS}
</style></head><body>${markup}</body></html>`;

  const iframe = document.createElement('iframe');
  iframe.setAttribute('aria-hidden', 'true');
  iframe.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden;';
  const loaded = new Promise((resolve) => {
    iframe.addEventListener('load', resolve, { once: true });
  });
  iframe.srcdoc = html;
  document.body.appendChild(iframe);
  await loaded;

  const win = iframe.contentWindow;
  await waitForFonts(iframe.contentDocument);
  await nextFrame();

  const cleanup = () => setTimeout(() => iframe.remove(), 500);
  win.addEventListener('afterprint', cleanup, { once: true });
  setTimeout(() => iframe.isConnected && iframe.remove(), 60_000);
  win.focus();
  win.print();
}

const PRINT_HOST_ID = 'bl-print-host';
const PRINT_HOST_CSS = `
#${PRINT_HOST_ID} { display: none; }
@media print {
  @page { size: A5 portrait; margin: 0; }
  html, body {
    margin: 0 !important; padding: 0 !important; background: #fff !important;
    height: auto !important; min-height: 0 !important; overflow: visible !important;
  }
  body > *:not(#${PRINT_HOST_ID}) { display: none !important; }
  #${PRINT_HOST_ID} { display: block !important; }
  .bl-print-page { break-inside: avoid; page-break-inside: avoid; break-after: page; page-break-after: always; width: 100% !important; margin: 0 !important; padding: 0 !important; }
  .bl-print-page:last-child { break-after: auto; page-break-after: auto; }
  .bl-print-page img { display: block; width: 99% !important; max-width: none !important; height: auto !important; margin: 0 auto; }
}
@supports (-webkit-touch-callout: none) {
  @media print { .bl-print-page img { width: 96% !important; } }
}`;

let releasePrintHost = null;

/** Mobile print: rendered pages become print-only images, then the print dialog opens. */
async function printPageImages(canvases, title) {
  releasePrintHost?.();
  const blobs = await Promise.all(
    canvases.map(
      (canvas) =>
        new Promise((resolve, reject) => {
          canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('Could not prepare the bill for printing'))), 'image/jpeg', JPEG_QUALITY);
        }),
    ),
  );
  const urls = blobs.map((blob) => URL.createObjectURL(blob));

  const host = document.createElement('div');
  host.id = PRINT_HOST_ID;
  host.setAttribute('aria-hidden', 'true');
  const style = document.createElement('style');
  style.textContent = PRINT_HOST_CSS;
  host.appendChild(style);
  const images = urls.map((url) => {
    const page = document.createElement('div');
    page.className = 'bl-print-page';
    const img = new Image();
    img.alt = '';
    img.src = url;
    page.appendChild(img);
    host.appendChild(page);
    return img;
  });
  document.body.appendChild(host);
  await Promise.all(images.map((img) => img.decode().catch(() => {})));

  const previousTitle = document.title;
  document.title = title;
  const release = () => {
    window.removeEventListener('pointerdown', release, true);
    window.removeEventListener('keydown', release, true);
    host.remove();
    urls.forEach((url) => URL.revokeObjectURL(url));
    if (document.title === title) document.title = previousTitle;
    if (releasePrintHost === release) releasePrintHost = null;
  };
  releasePrintHost = release;

  await nextFrame();
  window.print();
  window.addEventListener('pointerdown', release, true);
  window.addEventListener('keydown', release, true);
}

/**
 * Prints the A5 bill: desktop via iframe, Android via print-only images, iOS via the PDF share sheet,
 * Mac Safari via a PDF tab. Returns an action when another tap is needed.
 */
export async function printBill({ bill, business, logoUrl }) {
  const macSafari = isDesktopSafari();
  if (!isMobilePlatform() && !macSafari) {
    await printViaIframe(bill, business, logoUrl);
    return null;
  }

  const filename = billFileBase(bill);
  const canvases = await rasterizeBill(bill, business, logoUrl);

  if (!macSafari && !isIOS() && typeof window.print === 'function') {
    try {
      await printPageImages(canvases, filename);
      canvases.forEach(releaseCanvas);
      return null;
    } catch {
      releasePrintHost?.();
    }
  }

  const blob = (await buildPdf(canvases, { title: filename, siteName: business?.siteName })).output('blob');
  if (macSafari) {
    if (openPdfTab(blob)) return null;
    return {
      filename: `${filename}.pdf`,
      actionLabel: 'Open PDF',
      open: async () => {
        if (!openPdfTab(blob)) downloadBlob(blob, `${filename}.pdf`);
      },
    };
  }

  const file = shareableFile(blob, `${filename}.pdf`);
  if (!file) {
    downloadBlob(blob, `${filename}.pdf`);
    return null;
  }
  const open = async () => {
    const shown = await sharePdf(file).catch(() => false);
    if (!shown) downloadBlob(blob, file.name);
  };
  try {
    if (await sharePdf(file)) return null;
  } catch {
    downloadBlob(blob, file.name);
    return null;
  }
  return { filename: file.name, actionLabel: 'Print', open };
}
