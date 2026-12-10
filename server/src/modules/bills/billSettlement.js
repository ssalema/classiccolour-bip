import { Bill } from '../../models/Bill.js';
import { Customer } from '../../models/Customer.js';
import { LEDGER_MODE, PAYMENT_KIND } from '../../constants/index.js';
import { ApiError } from '../../utils/ApiError.js';
import { paymentStatusOf, roundMoney } from '../../utils/money.js';

const BILL_CHANGED = 'This bill changed while the payment was being saved. Please reload it and try again.';

/**
 * Adds cash and/or advance to a bill. The update matches the state just read, so two payments can't double-count.
 * Does not bump `updatedAt`, which tracks the bill's content.
 */
export async function settleBill(bill, { cash = 0, advance = 0 }, session) {
  const paidAmount = roundMoney(bill.paidAmount + cash);
  const advanceApplied = roundMoney(bill.advanceApplied + advance);
  const balanceDue = roundMoney(bill.total - paidAmount - advanceApplied);
  if (balanceDue < -0.004) throw ApiError.badRequest('Payment is more than the amount pending on this bill.');

  const updated = await Bill.findOneAndUpdate(
    { _id: bill._id, deletedAt: null, retainedAt: null, paidAmount: bill.paidAmount, advanceApplied: bill.advanceApplied },
    { $set: { paidAmount, advanceApplied, balanceDue: Math.max(0, balanceDue), paymentStatus: paymentStatusOf(bill.total, balanceDue) } },
    { returnDocument: 'after', session, timestamps: false },
  ).lean();
  if (!updated) throw ApiError.conflict(BILL_CHANGED);
  return updated;
}

/** Spreads `amount` over a customer's unpaid bills, oldest first. `as` is 'cash' or 'advance'. */
export async function allocateOldestFirst(customerId, amount, as, session) {
  const bills = await Bill.find({ customer: customerId, deletedAt: null, retainedAt: null, balanceDue: { $gt: 0 } })
    .sort({ date: 1, _id: 1 })
    .select('billNo total paidAmount advanceApplied balanceDue')
    .session(session)
    .lean();

  let left = roundMoney(amount);
  const allocations = [];
  for (const bill of bills) {
    if (left <= 0) break;
    const part = roundMoney(Math.min(left, bill.balanceDue));
    if (part <= 0) continue;
    await settleBill(bill, { [as]: part }, session);
    allocations.push({ bill: bill._id, billNo: bill.billNo, amount: part });
    left = roundMoney(left - part);
  }
  return { allocations, left };
}

/** Shown in the ledger's bill column for money settled against the opening balance. */
export const OPENING_BALANCE_LABEL = 'Opening balance';

/**
 * Spreads `amount` over everything a customer owes: the opening balance first (it is the oldest),
 * then unpaid bills oldest first. The caller takes `opening` off `openingDue` via adjustCustomer,
 * whose guard stops two payments from settling the same opening balance.
 */
export async function allocatePending(customerId, amount, as, session) {
  const customer = await Customer.findById(customerId).select('openingDue').session(session).lean();
  const opening = roundMoney(Math.max(0, Math.min(amount, customer?.openingDue ?? 0)));
  const { allocations, left } = await allocateOldestFirst(customerId, roundMoney(amount - opening), as, session);
  return { opening, allocations, left };
}

/** Ledger row for money settled against the opening balance: real money (`mode`) or advance. */
export const openingRow = (customer, amount, { mode, source, date, note, batchId }) => ({
  customer,
  bill: null,
  billNo: OPENING_BALANCE_LABEL,
  kind: mode === LEDGER_MODE.ADVANCE ? PAYMENT_KIND.ADVANCE_APPLIED : PAYMENT_KIND.BILL_PAYMENT,
  amount,
  mode,
  source,
  date,
  note: note || OPENING_BALANCE_LABEL,
  batchId,
});

/** Ledger rows for cash settled against bills. */
export const billPaymentRows = (customer, allocations, { mode, source, date, note, batchId }) =>
  allocations.map((a) => ({
    customer,
    bill: a.bill,
    billNo: a.billNo,
    kind: PAYMENT_KIND.BILL_PAYMENT,
    amount: a.amount,
    mode,
    source,
    date,
    note,
    batchId,
  }));

/** Ledger rows for advance applied to bills. */
export const advanceAppliedRows = (customer, allocations, { source, date, note, batchId }) =>
  allocations.map((a) => ({
    customer,
    bill: a.bill,
    billNo: a.billNo,
    kind: PAYMENT_KIND.ADVANCE_APPLIED,
    amount: a.amount,
    mode: LEDGER_MODE.ADVANCE,
    source,
    date,
    note,
    batchId,
  }));
