import { Fragment } from 'react';
import { amountInWords } from '../../utils/amountInWords';
import { formatAmount, formatChallanDate, formatNumber, formatPhone, roundMoney } from '../../utils/format';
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
export function normalizeBill(bill) {
  const items = (bill.items ?? [])
    .filter((i) => String(i.description ?? '').trim())
    .map((i) => ({
      description: i.description,
      unit: i.unit ?? '',
      qty: Number(i.qty) || 0,
      rate: Number(i.rate) || 0,
      discountPercent: Number(i.discountPercent) || 0,
      amount: i.amount ?? lineAmount(i.qty, i.rate, i.discountPercent),
    }));
  const subtotal = bill.subtotal ?? roundMoney(items.reduce((t, i) => t + i.qty * i.rate, 0));
  const net = roundMoney(items.reduce((t, i) => t + i.amount, 0));
  const extraDiscount = Number(bill.extraDiscount) || 0;
  const total = bill.total ?? roundMoney(Math.max(0, net - extraDiscount));
  return {
    billNo: bill.billNo ?? '',
    date: bill.date,
    customerName: bill.customerName ?? bill.customer?.name ?? '',
    customerPhone: bill.customerPhone ?? bill.customer?.phone ?? '',
    customerAddress: bill.customerAddress ?? bill.customer?.address ?? '',
    deliveryName: bill.deliveryPerson?.name ?? '',
    deliveryPhone: bill.deliveryPerson?.phone ?? '',
    items,
    subtotal,
    discount: roundMoney(subtotal - net + extraDiscount),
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

function Header({ business, print, logoUrl, pageLabel }) {
  // Every saved number prints, so adding or removing one in Settings changes the next bill printed.
  const numbers = business.contactNumbers ?? [business.contactNumber, business.alternateNumber];
  const contacts = numbers.filter(Boolean).map((n) => formatPhone(n) || n);
  const showLogo = print.showLogo && logoUrl;
  return (
    <header className="bl-head">
      <div className="bl-title-row">
        {pageLabel && <span className="bl-page-no">{pageLabel}</span>}
        <span className="bl-title">BILL</span>
        {print.showContact && (contacts.length > 0 || business.email) && (
          <span className="bl-head-contact">
            {contacts.length > 0 && (
              <>
                <span className="bl-label">Contact:</span>{' '}
                <span className="bl-value">
                  {contacts.map((c, i) => (
                    <Fragment key={c}>
                      {i > 0 && ' / '}
                      <span className="bl-head-phone">{c}</span>
                    </Fragment>
                  ))}
                </span>
              </>
            )}
            {business.email && <span className="bl-head-email">{business.email}</span>}
          </span>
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

/**
 * The A5 bill, one `.bl-page` per A5_ITEM_LIMIT rows; totals print on the last page.
 * `business` = settings (siteName, tagline, address, contactNumbers, email, gstin, billing, print).
 */
export function BillSheet({ bill, business = {}, logoUrl = '' }) {
  const data = normalizeBill(bill);
  const print = { ...DEFAULT_PRINT, ...(business.print ?? {}) };
  const billing = business.billing ?? {};
  const pages = chunk(data.items, A5_ITEM_LIMIT);

  return (
    <div className="bl-root">
      {pages.map((rows, pageIndex) => {
        const last = pageIndex === pages.length - 1;
        const offset = pageIndex * A5_ITEM_LIMIT;
        const filler = pages.length === 1 ? Math.max(0, MIN_ROWS - rows.length) : 0;
        return (
          <div className="bl-page" key={pageIndex}>
            <Header
              business={business}
              print={print}
              logoUrl={logoUrl}
              pageLabel={pages.length > 1 ? `Page ${pageIndex + 1} of ${pages.length}` : ''}
            />

            <div className="bl-meta">
              <div className="bl-meta-row">
                <span className="bl-label">Bill No:</span>
                <span className="bl-value">{data.billNo || 'NA'}</span>
              </div>
              <div className="bl-meta-row bl-right">
                <span className="bl-label">Date:</span>
                <span className="bl-value">{formatChallanDate(data.date) || 'NA'}</span>
              </div>
              <div className="bl-meta-row">
                <span className="bl-label">Customer:</span>
                <span className="bl-value">{data.customerName || 'NA'}</span>
              </div>
              <div className="bl-meta-row bl-right">
                <span className="bl-label">Contact:</span>
                <span className="bl-value">{formatPhone(data.customerPhone) || 'NA'}</span>
              </div>
              {(data.deliveryName || data.deliveryPhone) && (
                <>
                  <div className="bl-meta-row">
                    <span className="bl-label">Delivery person:</span>
                    <span className="bl-value">{data.deliveryName || 'NA'}</span>
                  </div>
                  <div className="bl-meta-row bl-right">
                    <span className="bl-label">Delivery contact:</span>
                    <span className="bl-value">{formatPhone(data.deliveryPhone) || 'NA'}</span>
                  </div>
                </>
              )}
              {data.customerAddress && (
                <div className="bl-meta-row" style={{ gridColumn: '1 / -1' }}>
                  <span className="bl-label">Address:</span>
                  <span className="bl-value">{data.customerAddress}</span>
                </div>
              )}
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
                    <td className="bl-desc">{item.description}</td>
                    <td className="bl-col-qty">
                      {formatNumber(item.qty)}
                      {item.unit ? ` ${item.unit}` : ''}
                    </td>
                    <td className="bl-col-rate">{formatAmount(item.rate)}</td>
                    <td className="bl-col-disc">{item.discountPercent ? formatNumber(item.discountPercent) : 'NA'}</td>
                    <td className="bl-col-amount">{formatAmount(item.amount)}</td>
                  </tr>
                ))}
                {Array.from({ length: filler }, (_, i) => (
                  <tr className="bl-filler" key={`f-${i}`} aria-hidden="true">
                    <td />
                    <td />
                    <td />
                    <td />
                    <td />
                    <td />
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
                          <span>Balance due</span>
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
              </>
            ) : (
              <>
                <div className="bl-spacer" />
                <div className="bl-continued">Continued on next page…</div>
              </>
            )}
          </div>
        );
      })}
    </div>
  );
}
