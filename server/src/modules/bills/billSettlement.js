import { Bill } from '../../models/Bill.js';
import { DOC_STATUS, LEDGER_MODE, PAYMENT_KIND } from '../../constants/index.js';
import { ApiError } from '../../utils/ApiError.js';
import { paymentStatusOf, roundMoney } from '../../utils/money.js';

const BILL_CHANGED = 'This bill changed while the payment was being saved. Please reload it and try again.';

/**
 * Adds cash and/or advance to a bill's settlement. The write only matches the state just read,
 * so two payments on the same bill can never both count against the same balance.
 * Settlement never bumps `updatedAt`: that stays the version of the bill's content.
 */
export async function settleBill(bill, { cash = 0, advance = 0 }, session) {
  const paidAmount = roundMoney(bill.paidAmount + cash);
  const advanceApplied = roundMoney(bill.advanceApplied + advance);
  const balanceDue = roundMoney(bill.total - paidAmount - advanceApplied);
  if (balanceDue < -0.004) throw ApiError.badRequest('Payment is more than the amount due on this bill.');

  const updated = await Bill.findOneAndUpdate(
    { _id: bill._id, status: DOC_STATUS.ACTIVE, paidAmount: bill.paidAmount, advanceApplied: bill.advanceApplied },
    { $set: { paidAmount, advanceApplied, balanceDue: Math.max(0, balanceDue), paymentStatus: paymentStatusOf(bill.total, balanceDue) } },
    { returnDocument: 'after', session, timestamps: false },
  ).lean();
  if (!updated) throw ApiError.conflict(BILL_CHANGED);
  return updated;
}

/**
 * Spreads `amount` over a customer's unpaid bills, oldest first. `as` is 'cash' or 'advance'.
 * Returns the allocations and whatever could not be placed.
 */
export async function allocateOldestFirst(customerId, amount, as, session) {
  const bills = await Bill.find({ customer: customerId, status: DOC_STATUS.ACTIVE, balanceDue: { $gt: 0 } })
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
