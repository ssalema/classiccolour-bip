import { Bill } from '../../models/Bill.js';
import { Company } from '../../models/Company.js';
import { Customer } from '../../models/Customer.js';
import { Payment } from '../../models/Payment.js';
import { Product } from '../../models/Product.js';
import { Purchase } from '../../models/Purchase.js';
import { Setting } from '../../models/Setting.js';
import { StockMovement } from '../../models/StockMovement.js';
import { SupplierPayment } from '../../models/SupplierPayment.js';
import { env } from '../../config/env.js';
import { PAYMENT_KIND, PAYMENT_MODES, SETTINGS_KEY } from '../../constants/index.js';
import { ApiError } from '../../utils/ApiError.js';
import { roundMoney, roundQty } from '../../utils/money.js';
import { financialYear } from '../../utils/timezone.js';
import { LEDGERS, MODE_LABELS } from './ledger.catalog.js';

/**
 * Ledger reports, computed from the transaction collections on every request.
 *
 * Nothing is copied into a separate ledger table, so a report can never drift from the books or
 * hold a stale or duplicated entry: every bill, payment, purchase, advance, refund and stock move is
 * read where it was written. Each entry gets an id derived from its source document, and entries are
 * de-duplicated on that id before balances are run.
 *
 * Sign convention: balance = Σ(debit − credit). Positive reads "Dr", negative reads "Cr".
 */

/** Detailed reports stop listing rows past this many (totals stay exact). */
const MAX_ROWS = 20_000;
const EPS = 0.005;

const REAL_MODES = new Set(PAYMENT_MODES);
const inr = (v) => `₹${(Number(v) || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const idOf = (v) => (v ? String(v) : '');
const uniqueIds = (ids) => [...new Set(ids.filter(Boolean).map(String))];
const upTo = (to) => (to ? { $lte: to } : undefined);

const monthFormatter = new Intl.DateTimeFormat('en-GB', { timeZone: env.APP_TIMEZONE, year: 'numeric', month: '2-digit' });
/** "2026-09" for a date, in the app timezone. */
function monthKey(date) {
  const parts = Object.fromEntries(monthFormatter.formatToParts(date).map((p) => [p.type, p.value]));
  return `${parts.year}-${parts.month}`;
}

/** Orders entries by date, then by kind (a bill before the payment taken with it), then by source. */
const byTime = (a, b) => a.at - b.at || a.order - b.order || (a.tie < b.tie ? -1 : a.tie > b.tie ? 1 : 0);

// History projection: only the entries that change a document's value (edits of the total) or its
// life (delete / restore), with the total change pulled out.
const VALUE_HISTORY = {
  $map: {
    input: {
      $filter: {
        input: { $ifNull: ['$history', []] },
        as: 'h',
        cond: {
          $or: [
            { $in: ['$$h.action', ['delete', 'restore']] },
            { $in: ['total', { $ifNull: ['$$h.changes.field', []] }] },
          ],
        },
      },
    },
    as: 'h',
    in: {
      at: '$$h.at',
      action: '$$h.action',
      total: { $first: { $filter: { input: { $ifNull: ['$$h.changes', []] }, as: 'c', cond: { $eq: ['$$c.field', 'total'] } } } },
      // Set on a bill retained as a completed sale (and on its restore): from total to the settled amount.
      retained: { $first: { $filter: { input: { $ifNull: ['$$h.changes', []] }, as: 'c', cond: { $eq: ['$$c.field', 'retained'] } } } },
    },
  },
};

/**
 * The value timeline of a bill or purchase: created at its date for its original total, then every
 * edit that changed the total, every delete and every restore, each dated when it happened.
 * A bill retained as a completed sale cancels only its unpaid part (`kept` is what stays a sale),
 * and its restore brings back that same part.
 * If the history is incomplete (records older than edit tracking) every entry uses today's total.
 */
function valueTimeline(doc) {
  const docDate = new Date(doc.date);
  const history = (doc.history ?? []).filter((h) => h.at).sort((a, b) => new Date(a.at) - new Date(b.at));
  const isEdit = (h) => h.total && h.action !== 'delete' && h.action !== 'restore';
  const firstEdit = history.find(isEdit);
  let running = firstEdit ? Number(firstEdit.total.from) : Number(doc.total);
  // An edit may move the document's date past the edit itself; never list an entry before the document.
  const when = (at) => new Date(Math.max(new Date(at).getTime(), docDate.getTime()));
  const out = [{ kind: 'create', at: docDate, amount: running }];
  let deleted = false;
  let kept = null; // settled amount kept by the last delete when it retained the sale
  for (const h of history) {
    if (h.action === 'delete') {
      deleted = true;
      kept = h.retained ? Number(h.retained.to) : null;
      out.push({ kind: 'cancel', at: when(h.at), amount: roundMoney(running - (kept ?? 0)), kept, n: out.length });
    } else if (h.action === 'restore') {
      out.push({ kind: 'restore', at: when(h.at), amount: roundMoney(running - (kept ?? 0)), kept, n: out.length });
      kept = null;
    } else if (isEdit(h)) {
      const next = Number(h.total.to);
      const diff = roundMoney(next - running);
      if (Math.abs(diff) >= EPS) out.push({ kind: 'edit', at: when(h.at), amount: diff, from: running, to: next, n: out.length });
      running = next;
    }
  }
  if (doc.deletedAt && !deleted) out.push({ kind: 'cancel', at: when(doc.deletedAt), amount: running, n: out.length });
  if (!Number.isFinite(running) || Math.abs(running - Number(doc.total)) >= EPS) {
    const total = Number(doc.total);
    return out.filter((e) => e.kind !== 'edit').map((e) => ({ ...e, amount: e.kept == null ? total : roundMoney(total - e.kept) }));
  }
  return out;
}

const loadBills = (match) =>
  Bill.aggregate([
    { $match: match },
    { $project: { billNo: 1, date: 1, customer: 1, customerName: 1, total: 1, paidAmount: 1, advanceApplied: 1, deletedAt: 1, retainedAt: 1, history: VALUE_HISTORY } },
  ]);

const loadPurchases = (match) =>
  Purchase.aggregate([
    { $match: match },
    { $project: { purchaseNo: 1, invoiceNo: 1, date: 1, company: 1, companyName: 1, total: 1, history: VALUE_HISTORY } },
  ]);

// Entry builders. Each returns plain entries:
// { id, section, at, order, tie, type, debit, credit, memo, ref, refKind, refId, particulars, party, mode, note, by }

const entry = (fields) => ({ debit: 0, credit: 0, memo: null, ref: '', refKind: null, refId: null, party: '', mode: '', note: '', by: '', order: 2, ...fields });

/**
 * Bill entries. `side` is 'debit' for the customer's account (a bill raises what they owe) and
 * 'credit' for the sales account.
 */
function billEntries(bill, { side, section, showCancelled }) {
  if (!showCancelled && bill.deletedAt) return [];
  const raise = side;
  const lower = side === 'debit' ? 'credit' : 'debit';
  const base = { section, ref: bill.billNo, refKind: 'Bill', refId: idOf(bill._id), party: bill.customerName, tie: idOf(bill._id) };
  // Retained as a completed sale, with cancellations hidden: one entry for what was settled, which
  // its untouched payments balance. Earlier delete / restore pairs net to nothing, so they can go.
  if (!showCancelled && bill.retainedAt) {
    const settled = roundMoney((bill.paidAmount ?? 0) + (bill.advanceApplied ?? 0));
    return [entry({ ...base, id: `bill:${bill._id}:retained`, at: new Date(bill.date), order: 0, type: 'bill', [raise]: settled, particulars: `Bill ${bill.billNo} (retained as completed sale)` })];
  }
  const out = [];
  for (const e of valueTimeline(bill)) {
    const id = `bill:${bill._id}:${e.kind}:${e.n ?? 0}`;
    if (e.kind === 'create') {
      out.push(entry({ ...base, id, at: e.at, order: 0, type: 'bill', [raise]: e.amount, particulars: `Bill ${bill.billNo}` }));
    } else if (e.kind === 'edit') {
      out.push(entry({
        ...base, id, at: e.at, order: 1, type: 'bill_edit',
        [e.amount > 0 ? raise : lower]: Math.abs(e.amount),
        particulars: `Bill ${bill.billNo} edited: ${inr(e.from)} → ${inr(e.to)}`,
      }));
    } else if (showCancelled && e.kind === 'cancel' && e.amount >= EPS) {
      // Before the refund / "credited to advance" rows written by the same delete, at the same instant.
      const particulars = e.kept == null
        ? `Bill ${bill.billNo} cancelled`
        : `Bill ${bill.billNo} retained as completed sale: ${inr(e.amount)} pending cancelled`;
      out.push(entry({ ...base, id, at: e.at, order: 1, type: 'bill_cancel', [lower]: e.amount, particulars }));
    } else if (showCancelled && e.kind === 'restore' && e.amount >= EPS) {
      out.push(entry({ ...base, id, at: e.at, order: 1, type: 'bill_restore', [raise]: e.amount, particulars: `Bill ${bill.billNo} restored` }));
    }
  }
  return out;
}

/** Purchase entries. `side` is 'credit' for the supplier's account and 'debit' for the purchase account. */
function purchaseEntries(purchase, { side, section }) {
  const raise = side;
  const lower = side === 'debit' ? 'credit' : 'debit';
  const invoice = purchase.invoiceNo ? ` (Inv. ${purchase.invoiceNo})` : '';
  const base = { section, ref: purchase.purchaseNo, refKind: 'Purchase', refId: idOf(purchase._id), party: purchase.companyName, tie: idOf(purchase._id) };
  return valueTimeline(purchase).map((e) => {
    const id = `purchase:${purchase._id}:${e.kind}:${e.n ?? 0}`;
    if (e.kind === 'edit') {
      return entry({
        ...base, id, at: e.at, order: 1, type: 'purchase_edit',
        [e.amount > 0 ? raise : lower]: Math.abs(e.amount),
        particulars: `Purchase ${purchase.purchaseNo}${invoice} edited: ${inr(e.from)} → ${inr(e.to)}`,
      });
    }
    return entry({ ...base, id, at: e.at, order: 0, type: 'purchase', [raise]: e.amount, particulars: `Purchase ${purchase.purchaseNo}${invoice}` });
  });
}

// Money settled against the opening balance carries the label "Opening balance" instead of a bill number.
const against = (p) => (p.billNo ? ` against ${p.bill ? p.billNo : p.billNo.toLowerCase()}` : '');
const billRef = (p) => (p.bill ? { ref: p.billNo, refKind: 'Bill', refId: idOf(p.bill) } : {});

/**
 * A customer ledger row as it affects the customer's account. Internal moves (advance applied to a
 * bill, money moved between a bill and advance) change nothing the customer owes overall, so they
 * are memo rows: listed, with no debit or credit.
 */
function customerMoneyEntry(p, section) {
  const real = REAL_MODES.has(p.mode);
  const a = Number(p.amount);
  const base = { id: `payment:${p._id}`, section, at: p.date, tie: idOf(p._id), mode: p.mode, note: p.note, by: p.createdByName, ...billRef(p) };
  switch (p.kind) {
    case PAYMENT_KIND.BILL_PAYMENT:
      // The matching "credited to advance" row tells this story once.
      if (!real) return null;
      return a >= 0
        ? entry({ ...base, type: 'payment', credit: a, particulars: `Payment received${against(p)}` })
        : entry({ ...base, type: 'refund', debit: -a, order: 3, particulars: `Payment refunded${against(p)}` });
    case PAYMENT_KIND.ADVANCE_DEPOSIT:
      if (real) {
        return a >= 0
          ? entry({ ...base, type: 'advance', credit: a, particulars: p.bill ? `Advance deposit (extra paid on ${p.billNo})` : 'Advance deposit' })
          : entry({ ...base, type: 'refund', debit: -a, particulars: 'Advance deposit reversed' });
      }
      return entry({ ...base, type: 'adjustment', memo: a, particulars: `${inr(a)} credited to advance${p.billNo ? ` from ${p.billNo}` : ''}` });
    case PAYMENT_KIND.ADVANCE_APPLIED:
      return entry({
        ...base,
        type: 'adjustment',
        memo: a,
        particulars: a >= 0 ? `Advance ${inr(a)} adjusted${against(p) || ' against pending'}` : `Advance ${inr(-a)} returned from ${p.billNo || 'bill'}`,
      });
    case PAYMENT_KIND.ADVANCE_REFUND:
      return entry({ ...base, type: 'refund', debit: a, particulars: 'Advance refunded' });
    default:
      return null;
  }
}

/** The advance account of a customer: Cr = advance held. */
function advanceEntry(p, section) {
  const a = Number(p.amount);
  const real = REAL_MODES.has(p.mode);
  const base = { id: `payment:${p._id}`, section, at: p.date, tie: idOf(p._id), mode: p.mode, note: p.note, by: p.createdByName, ...billRef(p) };
  switch (p.kind) {
    case PAYMENT_KIND.ADVANCE_DEPOSIT:
      if (real) return entry({ ...base, type: 'advance', [a >= 0 ? 'credit' : 'debit']: Math.abs(a), particulars: p.bill ? `Advance deposit (extra paid on ${p.billNo})` : 'Advance deposit' });
      return entry({ ...base, type: 'transfer', [a >= 0 ? 'credit' : 'debit']: Math.abs(a), particulars: `Credited to advance${p.billNo ? ` from ${p.billNo}` : ''}` });
    case PAYMENT_KIND.ADVANCE_APPLIED:
      return a >= 0
        ? entry({ ...base, type: 'adjustment', debit: a, particulars: `Adjusted${against(p) || ' against pending'}` })
        : entry({ ...base, type: 'returned', credit: -a, particulars: `Returned from ${p.billNo || 'bill'}` });
    case PAYMENT_KIND.ADVANCE_REFUND:
      return entry({ ...base, type: 'refund', debit: a, particulars: 'Advance refunded' });
    default:
      return null;
  }
}

/** Cash / bank book row for customer money: Dr = received, Cr = paid out. */
function bookCustomerEntry(p, names) {
  const a = Number(p.amount);
  const who = names.get(idOf(p.customer)) ?? 'Customer';
  const base = { id: `payment:${p._id}`, section: 'book', at: p.date, tie: idOf(p._id), mode: p.mode, note: p.note, by: p.createdByName, party: who, ...billRef(p) };
  switch (p.kind) {
    case PAYMENT_KIND.BILL_PAYMENT:
      return a >= 0
        ? entry({ ...base, type: 'payment', debit: a, particulars: `Received from ${who}${against(p)}` })
        : entry({ ...base, type: 'refund', credit: -a, particulars: `Refunded to ${who}${against(p)}` });
    case PAYMENT_KIND.ADVANCE_DEPOSIT:
      return entry({ ...base, type: 'advance', [a >= 0 ? 'debit' : 'credit']: Math.abs(a), particulars: `Advance from ${who}` });
    case PAYMENT_KIND.ADVANCE_REFUND:
      return entry({ ...base, type: 'refund', credit: a, particulars: `Advance refunded to ${who}` });
    default:
      return null;
  }
}

/**
 * A supplier payment, as `side` ('debit' on the supplier's account, 'credit' in a cash/bank book)
 * plus its reversal when it was voided. Voided payments are left out entirely unless asked for.
 */
function supplierPaymentEntries(sp, { side, section, showCancelled, party, payType }) {
  if (sp.voidedAt && !showCancelled) return [];
  const other = side === 'debit' ? 'credit' : 'debit';
  const ref = { ref: sp.purchaseNo, refKind: 'Purchase', refId: idOf(sp.purchase) };
  const reference = sp.reference ? ` · Ref ${sp.reference}` : '';
  const base = { section, mode: sp.mode, by: sp.createdByName, party, tie: idOf(sp._id), ...ref };
  const out = [
    entry({
      ...base, id: `supplier-payment:${sp._id}`, at: sp.date, type: payType, [side]: sp.amount, note: sp.note,
      particulars: `${section === 'book' ? `Paid to ${party}` : 'Payment made'}${sp.purchaseNo ? ` for ${sp.purchaseNo}` : ''}${reference}`,
    }),
  ];
  if (sp.voidedAt) {
    out.push(entry({
      ...base, id: `supplier-payment:${sp._id}:void`, at: new Date(Math.max(new Date(sp.voidedAt).getTime(), new Date(sp.date).getTime())), order: 3,
      type: 'payment_void', [other]: sp.amount,
      particulars: `Payment${sp.purchaseNo ? ` for ${sp.purchaseNo}` : ''} voided${sp.voidedByName ? ` by ${sp.voidedByName}` : ''}`,
    }));
  }
  return out;
}

// Ledger sources: each returns { entries, sections: Map(key → meta), title, party }

const partyFilter = (field, partyId) => (partyId ? { [field]: partyId } : {});

async function customerAccounts(partyId) {
  const customers = await Customer.find(partyId ? { _id: partyId } : {})
    .select('name phone openingBalance advanceBalance stats.outstanding createdAt')
    .lean();
  if (partyId && !customers.length) throw ApiError.notFound('Customer not found');
  return customers;
}

async function customerLedger({ partyId, to, opts }) {
  const customers = await customerAccounts(partyId);
  const date = upTo(to);
  const [bills, payments] = await Promise.all([
    // Aggregations don't cast ids, so the ObjectId read back is used, not the string from the URL.
    loadBills({ ...partyFilter('customer', partyId ? customers[0]._id : null), ...(date && { date }) }),
    Payment.find({ ...partyFilter('customer', partyId), ...(date && { date }) })
      .select('customer bill billNo kind amount mode date note createdByName')
      .lean(),
  ]);

  const entries = [];
  for (const b of bills) entries.push(...billEntries(b, { side: 'debit', section: idOf(b.customer), showCancelled: opts.showCancelled }));
  for (const p of payments) {
    const e = customerMoneyEntry(p, idOf(p.customer));
    if (e) entries.push(e);
  }

  // Dues carried over from before the app: the oldest entry on the account.
  const earliest = new Map();
  for (const e of entries) {
    const t = new Date(e.at).getTime();
    if (!earliest.has(e.section) || t < earliest.get(e.section)) earliest.set(e.section, t);
  }
  const sections = new Map();
  for (const c of customers) {
    const key = idOf(c._id);
    sections.set(key, {
      name: c.name,
      subtitle: c.phone ? `+91 ${c.phone}` : '',
      refKind: 'Customer',
      refId: key,
      expected: roundMoney((c.stats?.outstanding ?? 0) - (c.advanceBalance ?? 0)),
      extra: { outstanding: roundMoney(c.stats?.outstanding ?? 0), advance: roundMoney(c.advanceBalance ?? 0) },
    });
    if (c.openingBalance > 0) {
      const at = new Date(Math.min(new Date(c.createdAt).getTime(), earliest.get(key) ?? Infinity));
      entries.push(entry({ id: `opening:${key}`, section: key, at, order: -1, tie: '', type: 'opening', debit: c.openingBalance, particulars: 'Opening balance brought forward', refKind: 'Customer', refId: key }));
    }
  }
  return { entries, sections };
}

async function supplierLedger({ partyId, to, opts }) {
  const companies = await Company.find(partyId ? { _id: partyId } : {}).select('name gstin stats.outstanding').lean();
  if (partyId && !companies.length) throw ApiError.notFound('Supplier not found');
  const date = upTo(to);
  const [purchases, payments] = await Promise.all([
    loadPurchases({ ...partyFilter('company', partyId ? companies[0]._id : null), ...(date && { date }) }),
    SupplierPayment.find({ ...partyFilter('company', partyId), ...(date && { date }) }).lean(),
  ]);
  const entries = [];
  for (const p of purchases) entries.push(...purchaseEntries(p, { side: 'credit', section: idOf(p.company) }));
  for (const sp of payments) {
    entries.push(...supplierPaymentEntries(sp, { side: 'debit', section: idOf(sp.company), showCancelled: opts.showCancelled, party: '', payType: 'payment' }));
  }
  const sections = new Map(companies.map((c) => [idOf(c._id), {
    name: c.name,
    subtitle: c.gstin ? `GSTIN ${c.gstin}` : '',
    refKind: 'Company',
    refId: idOf(c._id),
    expected: roundMoney(-(c.stats?.outstanding ?? 0)),
    extra: { outstanding: roundMoney(c.stats?.outstanding ?? 0) },
  }]));
  return { entries, sections };
}

/** Cash or bank book: every real money movement in `modes`. */
async function bookLedger({ to, opts }, modes, name) {
  const chosen = opts.modes?.length ? modes.filter((m) => opts.modes.includes(m)) : modes;
  const date = upTo(to);
  const [payments, supplierPayments] = await Promise.all([
    Payment.find({ mode: { $in: chosen }, kind: { $ne: PAYMENT_KIND.ADVANCE_APPLIED }, ...(date && { date }) })
      .select('customer bill billNo kind amount mode date note createdByName')
      .lean(),
    SupplierPayment.find({ mode: { $in: chosen }, ...(date && { date }) }).lean(),
  ]);
  const [customers, companies] = await Promise.all([
    Customer.find({ _id: { $in: uniqueIds(payments.map((p) => p.customer)) } }).select('name').lean(),
    Company.find({ _id: { $in: uniqueIds(supplierPayments.map((p) => p.company)) } }).select('name').lean(),
  ]);
  const customerNames = new Map(customers.map((c) => [idOf(c._id), c.name]));
  const companyNames = new Map(companies.map((c) => [idOf(c._id), c.name]));

  const entries = [];
  for (const p of payments) {
    const e = bookCustomerEntry(p, customerNames);
    if (e) entries.push(e);
  }
  for (const sp of supplierPayments) {
    entries.push(...supplierPaymentEntries(sp, {
      side: 'credit', section: 'book', showCancelled: opts.showCancelled, party: companyNames.get(idOf(sp.company)) ?? 'Supplier', payType: 'supplier_payment',
    }));
  }
  const subtitle = chosen.map((m) => MODE_LABELS[m]).join(', ');
  return { entries, sections: new Map([['book', { name, subtitle }]]) };
}

async function salesLedger({ partyId, to, opts }) {
  const customer = partyId ? (await customerAccounts(partyId))[0] : null;
  const date = upTo(to);
  const bills = await loadBills({ ...partyFilter('customer', customer?._id), ...(date && { date }) });
  const entries = bills.flatMap((b) => billEntries(b, { side: 'credit', section: 'sales', showCancelled: opts.showCancelled }));
  return {
    entries,
    sections: new Map([['sales', { name: customer ? `Sales to ${customer.name}` : 'Sales account', subtitle: customer?.phone ? `+91 ${customer.phone}` : '' }]]),
    party: customer && { id: idOf(customer._id), name: customer.name, subtitle: customer.phone ? `+91 ${customer.phone}` : '' },
  };
}

async function purchaseLedger({ partyId, to }) {
  const company = partyId ? await Company.findById(partyId).select('name gstin').lean() : null;
  if (partyId && !company) throw ApiError.notFound('Supplier not found');
  const date = upTo(to);
  const purchases = await loadPurchases({ ...partyFilter('company', company?._id), ...(date && { date }) });
  const entries = purchases.flatMap((p) => purchaseEntries(p, { side: 'debit', section: 'purchase' }));
  return {
    entries,
    sections: new Map([['purchase', { name: company ? `Purchases from ${company.name}` : 'Purchase account', subtitle: company?.gstin ? `GSTIN ${company.gstin}` : '' }]]),
    party: company && { id: idOf(company._id), name: company.name, subtitle: company.gstin ? `GSTIN ${company.gstin}` : '' },
  };
}

async function advanceLedger({ partyId, to }) {
  const customers = await customerAccounts(partyId);
  const date = upTo(to);
  const payments = await Payment.find({
    ...partyFilter('customer', partyId),
    kind: { $in: [PAYMENT_KIND.ADVANCE_DEPOSIT, PAYMENT_KIND.ADVANCE_APPLIED, PAYMENT_KIND.ADVANCE_REFUND] },
    ...(date && { date }),
  })
    .select('customer bill billNo kind amount mode date note createdByName')
    .lean();
  const entries = payments.map((p) => advanceEntry(p, idOf(p.customer))).filter(Boolean);
  const sections = new Map(customers.map((c) => [idOf(c._id), {
    name: c.name,
    subtitle: c.phone ? `+91 ${c.phone}` : '',
    refKind: 'Customer',
    refId: idOf(c._id),
    expected: roundMoney(-(c.advanceBalance ?? 0)),
    extra: { advance: roundMoney(c.advanceBalance ?? 0) },
  }]));
  return { entries, sections };
}

const STOCK_TEXT = {
  opening: 'Opening stock',
  purchase: 'Purchase',
  purchase_edit: 'Purchase edited',
  purchase_delete: 'Purchase cancelled',
  sale: 'Sale',
  sale_edit: 'Bill edited',
  adjustment: 'Manual adjustment',
};

async function stockLedger({ partyId }) {
  const products = await Product.find(partyId ? { _id: partyId } : {}).select('name stock isActive').lean();
  if (partyId && !products.length) throw ApiError.notFound('Product not found');
  // Every movement is read (not only up to `to`): a purchase or sale entered late is dated by its
  // document, which can fall inside the period even when the movement was written after it.
  const moves = await StockMovement.find(partyFilter('product', partyId)).select('product type qty ref note byName createdAt').lean();
  const refIds = (kind) => uniqueIds(moves.filter((m) => m.ref?.kind === kind).map((m) => m.ref.id));
  const [bills, purchases] = await Promise.all([
    Bill.find({ _id: { $in: refIds('Bill') } }).select('date customerName').lean(),
    Purchase.find({ _id: { $in: refIds('Purchase') } }).select('date companyName').lean(),
  ]);
  const billDocs = new Map(bills.map((b) => [idOf(b._id), b]));
  const purchaseDocs = new Map(purchases.map((p) => [idOf(p._id), p]));

  const entries = moves.map((m) => {
    const doc = m.ref?.kind === 'Bill' ? billDocs.get(idOf(m.ref.id)) : m.ref?.kind === 'Purchase' ? purchaseDocs.get(idOf(m.ref.id)) : null;
    const original = m.type === 'sale' || m.type === 'purchase';
    const at = original && doc?.date ? doc.date : m.createdAt;
    const party = doc?.customerName ?? doc?.companyName ?? '';
    const qty = Number(m.qty);
    return entry({
      id: `stock:${m._id}`,
      section: idOf(m.product),
      at,
      order: m.type === 'opening' ? -1 : 2,
      tie: idOf(m._id),
      type: m.type,
      debit: qty > 0 ? qty : 0,
      credit: qty < 0 ? -qty : 0,
      ref: m.ref?.no ?? '',
      refKind: m.ref?.kind ?? null,
      refId: idOf(m.ref?.id) || null,
      party,
      particulars: [STOCK_TEXT[m.type] ?? m.type, m.ref?.no, party].filter(Boolean).join(' · '),
      note: m.type === 'opening' && m.note === 'Opening stock' ? '' : m.note,
      by: m.byName,
    });
  });
  const sections = new Map(products.map((p) => [idOf(p._id), {
    name: p.name,
    subtitle: p.isActive ? '' : 'Inactive',
    refKind: 'Product',
    refId: idOf(p._id),
    expected: roundQty(p.stock ?? 0),
    extra: { stock: roundQty(p.stock ?? 0) },
  }]));
  return { entries, sections };
}

// Assembly

function rowOf(e, balance) {
  return {
    id: e.id,
    date: e.at,
    type: e.type,
    ref: e.ref || '',
    refKind: e.refKind,
    refId: e.refId,
    particulars: e.particulars,
    party: e.party || '',
    mode: e.mode || '',
    debit: e.debit,
    credit: e.credit,
    memo: e.memo,
    balance,
    note: e.note || '',
    by: e.by || '',
  };
}

/**
 * Runs balances section by section: entries before `from` make the opening balance (for 'fy'
 * ledgers only those since the financial year began), entries in range become rows.
 */
function assemble(rawEntries, sectionMeta, { from, to, openingSince, opening, unit, view, hideEmpty, filter, verify }) {
  const round = unit === 'qty' ? roundQty : roundMoney;

  // One entry per source id, whatever was read twice.
  const unique = new Map();
  for (const e of rawEntries) {
    if (!e || unique.has(e.id)) continue;
    e.at = new Date(e.at);
    if (to && e.at > to) continue;
    if (!filter(e)) continue;
    unique.set(e.id, e);
  }

  const groups = new Map();
  for (const e of unique.values()) {
    if (!groups.has(e.section)) groups.set(e.section, []);
    groups.get(e.section).push(e);
  }

  const keys = new Set([...sectionMeta.keys(), ...groups.keys()]);
  const sections = [];
  let rowBudget = MAX_ROWS;
  let truncated = false;

  for (const key of keys) {
    const meta = sectionMeta.get(key) ?? { name: 'Removed record', subtitle: '' };
    const list = (groups.get(key) ?? []).sort(byTime);
    let open = 0;
    const inRange = [];
    for (const e of list) {
      if (from && e.at < from) {
        if (opening === 'all' || (opening === 'fy' && openingSince && e.at >= openingSince)) open += e.debit - e.credit;
      } else {
        inRange.push(e);
      }
    }
    open = round(open);

    let balance = open;
    let debit = 0;
    let credit = 0;
    const rows = [];
    for (const e of inRange) {
      balance = round(balance + e.debit - e.credit);
      debit += e.debit;
      credit += e.credit;
      rows.push(rowOf(e, balance));
    }
    const closing = round(balance);
    if (hideEmpty && !rows.length && Math.abs(open) < EPS && Math.abs(closing) < EPS) continue;

    const { expected, extra, name, subtitle, refKind, refId } = meta;
    const section = {
      key,
      name,
      subtitle: subtitle ?? '',
      refKind: refKind ?? null,
      refId: refId ?? null,
      extra: extra ?? null,
      opening: open,
      debit: round(debit),
      credit: round(credit),
      closing,
      count: rows.filter((r) => r.memo === null).length,
    };
    if (verify && expected !== undefined) section.verified = Math.abs(closing - expected) < (unit === 'qty' ? 0.0005 : EPS);
    if (view === 'detailed') {
      if (rows.length <= rowBudget) {
        section.rows = rows;
        rowBudget -= rows.length;
      } else {
        section.rows = rows.slice(0, Math.max(0, rowBudget));
        section.rowsOmitted = rows.length - section.rows.length;
        rowBudget = 0;
        truncated = true;
      }
    }
    // Month-by-month totals: the summary of a single account (and the Excel summary sheet).
    section.periods = periodsOf(open, inRange, round);
    sections.push(section);
  }

  sections.sort((a, b) => a.name.localeCompare(b.name, 'en', { sensitivity: 'base' }));
  return { sections, truncated };
}

/** Month-by-month totals of one section, each month opening where the last one closed. */
function periodsOf(opening, entries, round) {
  const months = new Map();
  for (const e of entries) {
    const key = monthKey(e.at);
    if (!months.has(key)) months.set(key, { month: key, debit: 0, credit: 0, count: 0 });
    const m = months.get(key);
    m.debit += e.debit;
    m.credit += e.credit;
    if (e.memo === null) m.count += 1;
  }
  let balance = opening;
  return [...months.values()].map((m) => {
    const row = { month: m.month, opening: balance, debit: round(m.debit), credit: round(m.credit), count: m.count };
    balance = round(balance + m.debit - m.credit);
    return { ...row, closing: balance };
  });
}

const totalsOf = (sections, round) => ({
  opening: round(sections.reduce((s, x) => s + x.opening, 0)),
  debit: round(sections.reduce((s, x) => s + x.debit, 0)),
  credit: round(sections.reduce((s, x) => s + x.credit, 0)),
  closing: round(sections.reduce((s, x) => s + x.closing, 0)),
});

// Outstanding: open documents as they stand now.

const DAY_MS = 24 * 60 * 60 * 1000;
const agingBucket = (days) => (days <= 30 ? 'd0_30' : days <= 60 ? 'd31_60' : days <= 90 ? 'd61_90' : 'd90_plus');
const emptyAging = () => ({ d0_30: 0, d31_60: 0, d61_90: 0, d90_plus: 0 });

async function outstandingLedger({ partyId, partyType, from, to, opts, view }) {
  const suppliers = partyType === 'supplier';
  const now = Date.now();
  const date = from || to ? { ...(from && { $gte: from }), ...(to && { $lte: to }) } : undefined;
  const wantOpening = !opts.types?.length || opts.types.includes('opening');
  const wantDocs = !opts.types?.length || opts.types.includes(suppliers ? 'purchase' : 'bill');

  let parties;
  let docs;
  if (suppliers) {
    parties = await Company.find(partyId ? { _id: partyId } : { 'stats.outstanding': { $gt: 0.004 } }).select('name gstin createdAt').lean();
    if (partyId && !parties.length) throw ApiError.notFound('Supplier not found');
    docs = wantDocs
      ? await Purchase.find({ company: { $in: parties.map((p) => p._id) }, balanceDue: { $gt: 0.004 }, ...(date && { date }) })
        .select('purchaseNo invoiceNo date company total paidAmount balanceDue')
        .sort({ date: 1, _id: 1 })
        .lean()
      : [];
  } else {
    const filter = partyId ? { _id: partyId } : { $or: [{ 'stats.outstanding': { $gt: 0.004 } }, { openingDue: { $gt: 0.004 } }] };
    parties = await Customer.find(filter).select('name phone openingDue createdAt').lean();
    if (partyId && !parties.length) throw ApiError.notFound('Customer not found');
    docs = wantDocs
      ? await Bill.find({ customer: { $in: parties.map((p) => p._id) }, deletedAt: null, retainedAt: null, balanceDue: { $gt: 0.004 }, ...(date && { date }) })
        .select('billNo date customer total paidAmount advanceApplied balanceDue')
        .sort({ date: 1, _id: 1 })
        .lean()
      : [];
  }

  const byParty = new Map();
  for (const d of docs) {
    const key = idOf(suppliers ? d.company : d.customer);
    if (!byParty.has(key)) byParty.set(key, []);
    byParty.get(key).push(d);
  }

  const sections = [];
  let rowBudget = MAX_ROWS;
  let truncated = false;
  const aging = emptyAging();
  for (const p of parties) {
    const key = idOf(p._id);
    const openingDue = !suppliers && wantOpening ? roundMoney(p.openingDue ?? 0) : 0;
    const list = byParty.get(key) ?? [];
    if (!list.length && openingDue < EPS && !partyId) continue;

    const partyAging = emptyAging();
    if (openingDue >= EPS) partyAging[agingBucket(Math.floor((now - new Date(p.createdAt).getTime()) / DAY_MS))] += openingDue;
    let balance = openingDue;
    let debit = 0;
    let credit = 0;
    const rows = list.map((d) => {
      const settled = roundMoney((d.paidAmount ?? 0) + (d.advanceApplied ?? 0));
      const age = Math.max(0, Math.floor((now - new Date(d.date).getTime()) / DAY_MS));
      partyAging[agingBucket(age)] += d.balanceDue;
      balance = roundMoney(balance + d.total - settled);
      debit += d.total;
      credit += settled;
      const no = suppliers ? d.purchaseNo : d.billNo;
      return {
        id: `${suppliers ? 'purchase' : 'bill'}:${d._id}`,
        date: d.date,
        type: suppliers ? 'purchase' : 'bill',
        ref: no,
        refKind: suppliers ? 'Purchase' : 'Bill',
        refId: idOf(d._id),
        particulars: suppliers ? `Purchase ${no}${d.invoiceNo ? ` (Inv. ${d.invoiceNo})` : ''}` : `Bill ${no}`,
        party: p.name,
        mode: '',
        debit: d.total,
        credit: settled,
        memo: null,
        balance,
        pending: d.balanceDue,
        age,
        note: '',
        by: '',
      };
    });
    for (const k of Object.keys(aging)) {
      partyAging[k] = roundMoney(partyAging[k]);
      aging[k] = roundMoney(aging[k] + partyAging[k]);
    }
    const section = {
      key,
      name: p.name,
      subtitle: suppliers ? (p.gstin ? `GSTIN ${p.gstin}` : '') : p.phone ? `+91 ${p.phone}` : '',
      refKind: suppliers ? 'Company' : 'Customer',
      refId: key,
      extra: null,
      opening: openingDue,
      debit: roundMoney(debit),
      credit: roundMoney(credit),
      closing: roundMoney(balance),
      count: rows.length,
      aging: partyAging,
    };
    if (view === 'detailed') {
      section.rows = rows.length <= rowBudget ? rows : rows.slice(0, rowBudget);
      if (rows.length > rowBudget) {
        section.rowsOmitted = rows.length - rowBudget;
        truncated = true;
      }
      rowBudget = Math.max(0, rowBudget - rows.length);
    }
    sections.push(section);
  }
  sections.sort((a, b) => b.closing - a.closing || a.name.localeCompare(b.name));
  return { sections, truncated, aging };
}

// Entry point

async function fyStartMonth() {
  const doc = await Setting.findOne({ key: SETTINGS_KEY }).select('billing.fyStartMonth').lean();
  return doc?.billing?.fyStartMonth ?? 4;
}

async function partyInfo(kind, partyId) {
  if (!partyId) return null;
  if (kind === 'customer') {
    const c = await Customer.findById(partyId).select('name phone').lean();
    return c && { id: idOf(c._id), name: c.name, subtitle: c.phone ? `+91 ${c.phone}` : '' };
  }
  if (kind === 'company') {
    const c = await Company.findById(partyId).select('name gstin').lean();
    return c && { id: idOf(c._id), name: c.name, subtitle: c.gstin ? `GSTIN ${c.gstin}` : '' };
  }
  if (kind === 'product') {
    const p = await Product.findById(partyId).select('name').lean();
    return p && { id: idOf(p._id), name: p.name, subtitle: '' };
  }
  return null;
}

const ALL_LABEL = { customer: 'All customers', company: 'All suppliers', product: 'All products' };

/**
 * Builds one ledger report.
 * query: { view, party, partyType, from, to, types, modes, showCancelled, showAdjustments, hideEmpty }
 */
export async function buildLedger(type, query) {
  const def = LEDGERS[type];
  if (!def) throw ApiError.notFound('Unknown ledger');
  const { view, from, to, types, modes, showCancelled, showAdjustments, hideEmpty, partyType } = query;
  const partyKind = def.party === 'partyType' ? (partyType === 'supplier' ? 'company' : 'customer') : def.party;
  const partyId = partyKind ? query.party : undefined;
  const opts = { types, modes, showCancelled, showAdjustments, hideEmpty };
  const unit = def.unit;
  const round = unit === 'qty' ? roundQty : roundMoney;
  const generatedAt = new Date();

  let result;
  let party = null;
  if (type === 'outstanding') {
    result = await outstandingLedger({ partyId, partyType, from, to, opts, view });
  } else {
    const ctx = { partyId, to, opts };
    const source = {
      customer: () => customerLedger(ctx),
      supplier: () => supplierLedger(ctx),
      cash: () => bookLedger(ctx, ['cash'], 'Cash in hand'),
      bank: () => bookLedger(ctx, def.modes, 'Bank / UPI account'),
      sales: () => salesLedger(ctx),
      purchase: () => purchaseLedger(ctx),
      stock: () => stockLedger(ctx),
      advance: () => advanceLedger(ctx),
    }[type];
    const { entries, sections: meta, party: p } = await source();
    party = p ?? null;

    const typeSet = types?.length ? new Set(types) : null;
    // The cash book already chose its mode; the bank book read only the chosen modes.
    const modeSet = modes?.length && def.modes.length && type !== 'bank' ? new Set(modes) : null;
    const filter = (e) => {
      if (typeSet && !typeSet.has(e.type)) return false;
      if (modeSet && !modeSet.has(e.mode)) return false;
      if (e.memo !== null && !showAdjustments) return false;
      return true;
    };
    const fy = from && def.opening === 'fy' ? financialYear(from, await fyStartMonth()) : null;
    // A balance can be checked against the stored account balance only when nothing is filtered
    // out and the report runs to today.
    const verify = !typeSet && !modeSet && (!to || to >= new Date(generatedAt.getTime() - DAY_MS));
    result = assemble(entries, meta, {
      from, to, openingSince: fy?.from, opening: def.opening, unit, view,
      // One account (a chosen party, or a single book like cash or sales) is always shown, even when empty.
      hideEmpty: partyId || !partyKind || type === 'sales' || type === 'purchase' ? false : hideEmpty,
      filter, verify,
    });
    if (fy) result.openingSince = fy.from;
  }

  if (!party) party = await partyInfo(partyKind, partyId);
  const checked = result.sections.filter((s) => s.verified !== undefined);
  return {
    type,
    title: def.label,
    view,
    unit,
    columns: def.columns,
    partyKind,
    partyType: type === 'outstanding' ? (partyType === 'supplier' ? 'supplier' : 'customer') : undefined,
    party,
    partyLabel: party?.name ?? (partyKind ? ALL_LABEL[partyKind] : ''),
    period: { from: from ?? null, to: to ?? null, openingSince: result.openingSince ?? null },
    asOfToday: type === 'outstanding',
    filters: {
      types: types ?? [],
      typeLabels: (types ?? []).map((t) => def.types[t]).filter(Boolean),
      modes: modes ?? [],
      modeLabels: (modes ?? []).map((m) => MODE_LABELS[m]).filter(Boolean),
      showCancelled,
      showAdjustments,
    },
    typeLabels: def.types,
    modeLabels: MODE_LABELS,
    sections: result.sections,
    totals: totalsOf(result.sections, round),
    aging: result.aging ?? null,
    truncated: result.truncated,
    verification: checked.length
      ? { checked: checked.length, mismatched: checked.filter((s) => !s.verified).length }
      : null,
    generatedAt,
  };
}

const PARTY_LISTS = {
  customer: () => Customer.find({}).select('name phone').lean(),
  company: () => Company.find({}).select('name').lean(),
  product: () => Product.find({}).select('name stock isActive').lean(),
};

/** Every customer, supplier or product by name, for the ledger account picker. */
export async function partyList(kind) {
  const rows = await PARTY_LISTS[kind]();
  return rows.sort((a, b) => String(a.name ?? '').localeCompare(String(b.name ?? ''), 'en', { sensitivity: 'base' }));
}
