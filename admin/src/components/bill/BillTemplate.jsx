import { useLayoutEffect, useRef, useState } from 'react';
import { amountInWords } from '../../utils/amountInWords';
import { formatAmount, formatChallanDate, formatNumber, formatPhone, roundMoney, toLocalContact } from '../../utils/format';
import { A5_ITEM_LIMIT } from '../../config/constants';

/** Single-page bills are padded to this many rows so short bills keep a steady layout. */
const MIN_ROWS = 10;

const DEFAULT_PRINT = {
  showLogo: true,
  showTagline: true,
  showAddress: true,
  showContact: true,
  showGstin: true,
  showPaymentDetails: true,
  showAmountInWords: true,
  showSignature: true,
  signatureLabel: 'Authorised Signatory',
};

const lineAmount = (qty, rate, disc) => roundMoney((Number(qty) || 0) * (Number(rate) || 0) * (1 - (Number(disc) || 0) / 100));

/** Normalises a saved bill or an editor draft into what the paper shows; amounts are recomputed for drafts. */
function normalizeBill(bill) {
  const items = (bill.items ?? [])
    .filter((i) => String(i.description ?? '').trim())
    .map((i) => ({
      description: i.description,
      shadeNo: String(i.shadeNo ?? '').trim(),
      qty: Number(i.qty) || 0,
      rate: Number(i.rate) || 0,
      discountPercent: Number(i.discountPercent) || 0,
      amount: i.amount ?? lineAmount(i.qty, i.rate, i.discountPercent),
    }));
  const subtotal = bill.subtotal ?? roundMoney(items.reduce((t, i) => t + i.qty * i.rate, 0));
  const net = roundMoney(items.reduce((t, i) => t + i.amount, 0));
  const extraDiscount = Number(bill.extraDiscount) || 0;
  const gst = bill.gst?.enabled ? bill.gst : null;
  // Paise added (+) or dropped (−) to make the total whole rupees.
  const roundOff = Number(bill.roundOff) || 0;
  const total = bill.total ?? roundMoney(Math.max(0, net - extraDiscount) + (gst ? gst.cgst + gst.sgst : 0) + roundOff);
  return {
    billNo: bill.billNo ?? '',
    date: bill.date,
    customerName: bill.customerName ?? bill.customer?.name ?? '',
    customerPhone: bill.customerPhone ?? bill.customer?.phone ?? '',
    // Only bills that charge GST show the customer's GSTIN.
    customerGstin: bill.gst?.enabled ? bill.customerGstin ?? '' : '',
    siteAddress: bill.siteAddress ?? '',
    deliveryName: bill.deliveryPerson?.name ?? '',
    deliveryPhone: bill.deliveryPerson?.phone ?? '',
    items,
    subtotal,
    discount: roundMoney(subtotal - net + extraDiscount),
    gst,
    roundOff,
    total,
    paidAmount: Number(bill.paidAmount) || 0,
    advanceApplied: Number(bill.advanceApplied) || 0,
    balanceDue: bill.balanceDue ?? total,
    notes: bill.notes ?? '',
    saved: Boolean(bill._id),
  };
}

function chunk(items, size) {
  if (!items.length) return [[]];
  const pages = [];
  for (let i = 0; i < items.length; i += size) pages.push(items.slice(i, i + size));
  return pages;
}

function Header({ business, print, logoUrl }) {
  // Every saved number prints, so adding or removing one in Settings changes the next bill printed.
  const numbers = business.contactNumbers ?? [business.contactNumber, business.alternateNumber];
  const contacts = numbers.filter(Boolean).map((n) => toLocalContact(n) || n);
  const showLogo = print.showLogo && logoUrl;
  return (
    <header className="bl-head">
      <div className="bl-title-row">
        <span className="bl-title">SELL BILL</span>
        {print.showContact && contacts.length > 0 && (
          <div className="bl-head-contact">
            {/* "Contact:" once, the numbers stacked under each other. */}
            <div className="bl-head-mob">
              <span className="bl-label">Contact:</span>
              <span className="bl-head-phones">
                {contacts.map((c) => (
                  <span key={c} className="bl-head-phone">{c}</span>
                ))}
              </span>
            </div>
          </div>
        )}
      </div>
      <div className="bl-biz">
        {showLogo ? (
          <img className="bl-logo" src={logoUrl} alt={business.siteName || 'Classic Colour'} crossOrigin="anonymous" />
        ) : (
          <div className="bl-biz-name">{business.siteName || 'Classic Colour'}</div>
        )}
        {print.showTagline && business.tagline && <div className="bl-tagline">{business.tagline}</div>}
        {print.showAddress && business.address && <div className="bl-biz-line">{business.address}</div>}
      </div>
    </header>
  );
}

/** Rows per page: at most A5_ITEM_LIMIT each, as a starting point before measuring. */
const defaultSizes = (count) => chunk(Array.from({ length: count }), A5_ITEM_LIMIT).map((p) => p.length);

/**
 * Splits rows across pages so each page fits on A5. Starts at A5_ITEM_LIMIT rows a page, then
 * measures after layout: a page that runs past A5 (wrapped descriptions, or totals + footer not
 * fitting under the last rows) hands its last row to the next page, opening a new last page if
 * needed, until every page fits. Runs before paint, so the overflowing layout is never shown.
 */
function usePageSizes(rootRef, count, key) {
  const [state, setState] = useState({ key, sizes: defaultSizes(count) });
  const sizes = state.key === key ? state.sizes : defaultSizes(count);

  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const pages = Array.from(root.children);
    if (pages.length !== sizes.length) return;
    const index = pages.findIndex((page) => {
      const limit = parseFloat(getComputedStyle(page).minHeight) || 0;
      return limit > 0 && page.offsetHeight > limit + 1;
    });
    if (index === -1) return;
    const next = [...sizes];
    const lastPage = index === next.length - 1;
    // Nothing left to move (a lone row, or a totals page with no rows): leave it as is.
    if (next[index] <= (lastPage ? 0 : 1)) return;
    next[index] -= 1;
    if (lastPage) next.push(1);
    else next[index + 1] += 1;
    setState({ key, sizes: next });
  });

  return sizes;
}

/** The A5 bill: rows split across `.bl-page`s that each fit A5; totals print on the last page. */
export function BillSheet({ bill, business = {}, logoUrl = '' }) {
  const data = normalizeBill(bill);
  const print = { ...DEFAULT_PRINT, ...(business.print ?? {}) };
  const billing = business.billing ?? {};
  const rootRef = useRef(null);
  // Anything that changes a page's height starts the split over.
  const layoutKey = JSON.stringify([data, print, billing, business.gstin, Boolean(logoUrl)]);
  const sizes = usePageSizes(rootRef, data.items.length, layoutKey);
  const pages = sizes.reduce((acc, size) => {
    const start = acc.reduce((t, p) => t + p.length, 0);
    acc.push(data.items.slice(start, start + size));
    return acc;
  }, []);

  return (
    <div className="bl-root" ref={rootRef}>
      {pages.map((rows, pageIndex) => {
        const last = pageIndex === pages.length - 1;
        const offset = sizes.slice(0, pageIndex).reduce((t, s) => t + s, 0);
        const filler = pages.length === 1 ? Math.max(0, MIN_ROWS - rows.length) : 0;
        const pageLabel = pages.length > 1 ? `Page ${pageIndex + 1} of ${pages.length}` : '';
        return (
          <div className="bl-page" key={pageIndex}>
            <Header business={business} print={print} logoUrl={logoUrl} />

            <div className="bl-meta">
              <div className="bl-meta-row">
                <span className="bl-label">Bill No:</span>
                <span className="bl-value">{data.billNo || 'NA'}</span>
              </div>
              <div className="bl-meta-row bl-right">
                <span className="bl-label">Date:</span>
                <span className="bl-value">{formatChallanDate(data.date) || 'NA'}</span>
              </div>
              {/* One flowing list: left column, right column, left… so an optional field leaves no gap. */}
              {[
                ['Customer', data.customerName || 'NA'],
                ['Contact', formatPhone(data.customerPhone) || 'NA'],
                data.customerGstin && ['GSTIN', data.customerGstin],
                (data.deliveryName || data.deliveryPhone) && ['Delivery person', data.deliveryName || 'NA'],
                (data.deliveryName || data.deliveryPhone) && ['Delivery contact', formatPhone(data.deliveryPhone) || 'NA'],
                // Can be long: capped so it wraps instead of widening the right column.
                data.siteAddress && ['Site address', data.siteAddress, { maxWidth: '95mm', justifySelf: 'end' }],
              ]
                .filter(Boolean)
                .map(([label, value, style], i) => (
                  <div key={label} className={i % 2 ? 'bl-meta-row bl-right' : 'bl-meta-row'} style={i % 2 ? style : undefined}>
                    <span className="bl-label">{label}:</span>
                    <span className="bl-value">{value}</span>
                  </div>
                ))}
            </div>

            <table className="bl-table">
              <thead>
                <tr>
                  <th className="bl-col-sr">Sr. No.</th>
                  <th className="bl-desc">Description</th>
                  <th className="bl-col-qty">Qty</th>
                  <th className="bl-col-rate">Rate</th>
                  <th className="bl-col-disc">Disc%</th>
                  <th className="bl-col-amount">Amount</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((item, i) => (
                  // eslint-disable-next-line react/no-array-index-key
                  <tr key={i}>
                    <td className="bl-col-sr">{offset + i + 1}</td>
                    <td className="bl-desc">
                      {item.description}
                      {item.shadeNo && item.shadeNo.toUpperCase() !== 'NA' && ` (${item.shadeNo})`}
                    </td>
                    <td className="bl-col-qty">
                      {formatNumber(item.qty)}
                    </td>
                    <td className="bl-col-rate">{formatAmount(item.rate)}</td>
                    <td className="bl-col-disc">{item.discountPercent ? formatNumber(item.discountPercent) : 'NA'}</td>
                    <td className="bl-col-amount">{formatAmount(item.amount)}</td>
                  </tr>
                ))}
                {Array.from({ length: filler }, (_, i) => (
                  <tr className="bl-filler" key={`f-${i}`} aria-hidden="true">
                    {Array.from({ length: 6 }, (_, c) => (
                      // eslint-disable-next-line react/no-array-index-key
                      <td key={c} />
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>

            {last ? (
              <>
                <div className="bl-bottom">
                  <div className="bl-words">
                    {print.showAmountInWords && (
                      <>
                        <span className="bl-label">Amount in words:</span>
                        <span className="bl-words-value">{amountInWords(data.total)}</span>
                      </>
                    )}
                    {data.notes && <div className="bl-notes">Note: {data.notes}</div>}
                  </div>
                  <div className="bl-totals">
                    <div className="bl-total-row">
                      <span>Subtotal</span>
                      <span>₹ {formatAmount(data.subtotal)}</span>
                    </div>
                    {data.discount > 0 && (
                      <div className="bl-total-row">
                        <span>Discount</span>
                        <span>− ₹ {formatAmount(data.discount)}</span>
                      </div>
                    )}
                    {data.gst && (
                      <>
                        <div className="bl-total-row">
                          <span>CGST ({formatNumber(data.gst.cgstPercent)}%)</span>
                          <span>₹ {formatAmount(data.gst.cgst)}</span>
                        </div>
                        <div className="bl-total-row">
                          <span>SGST ({formatNumber(data.gst.sgstPercent)}%)</span>
                          <span>₹ {formatAmount(data.gst.sgst)}</span>
                        </div>
                      </>
                    )}
                    {data.roundOff !== 0 && (
                      <div className="bl-total-row">
                        <span>Round off</span>
                        <span>{data.roundOff > 0 ? '+' : '−'} ₹ {formatAmount(Math.abs(data.roundOff))}</span>
                      </div>
                    )}
                    <div className="bl-total-row bl-grand">
                      <span>Total</span>
                      <span>₹ {formatAmount(data.total)}</span>
                    </div>
                    {print.showPaymentDetails && data.saved && (
                      <>
                        {data.advanceApplied > 0 && (
                          <div className="bl-total-row">
                            <span>Advance used</span>
                            <span>₹ {formatAmount(data.advanceApplied)}</span>
                          </div>
                        )}
                        <div className="bl-total-row">
                          <span>Paid</span>
                          <span>₹ {formatAmount(data.paidAmount)}</span>
                        </div>
                        <div className="bl-total-row bl-due">
                          <span>Balance pending</span>
                          <span>₹ {formatAmount(data.balanceDue)}</span>
                        </div>
                      </>
                    )}
                  </div>
                </div>
                <div className="bl-spacer" />
                <footer className="bl-foot">
                  <div>
                    {billing.footerMessage && <div className="bl-footer-msg">{billing.footerMessage}</div>}
                    {billing.terms && <div className="bl-terms">{billing.terms}</div>}
                    {print.showGstin && business.gstin && <div className="bl-gstin">GSTIN: {business.gstin}</div>}
                  </div>
                  {print.showSignature && (
                    <div className="bl-sign">
                      <div className="bl-sign-line">{print.signatureLabel || 'Authorised Signatory'}</div>
                    </div>
                  )}
                </footer>
                {pageLabel && <div className="bl-page-no">{pageLabel}</div>}
              </>
            ) : (
              <>
                <div className="bl-spacer" />
                <div className="bl-page-no">{pageLabel}</div>
              </>
            )}
          </div>
        );
      })}
    </div>
  );
}
