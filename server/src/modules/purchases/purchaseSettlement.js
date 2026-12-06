import { Purchase } from '../../models/Purchase.js';
import { SupplierPayment } from '../../models/SupplierPayment.js';
import { DOC_STATUS } from '../../constants/index.js';
import { ApiError } from '../../utils/ApiError.js';
import { paymentStatusOf, roundMoney } from '../../utils/money.js';
import { createdByFields } from '../../services/audit.js';

const CHANGED = 'This purchase changed while the payment was being saved. Please reload and try again.';

/**
 * Adds (or, with a negative amount, removes) money paid on one purchase. Conditional on the paid
 * amount just read, so two payments saved at once cannot both pass the "not more than due" check.
 */
export async function settlePurchase(purchase, amount, session) {
  const paidAmount = roundMoney(purchase.paidAmount + amount);
  const balanceDue = roundMoney(purchase.total - paidAmount);
  if (balanceDue < -0.004) throw ApiError.badRequest(`Payment is more than the ₹${purchase.balanceDue} due on ${purchase.purchaseNo}`);
  if (paidAmount < -0.004) throw ApiError.badRequest('Paid amount cannot go below zero');
  const updated = await Purchase.findOneAndUpdate(
    { _id: purchase._id, status: DOC_STATUS.ACTIVE, paidAmount: purchase.paidAmount, total: purchase.total },
    { $set: { paidAmount, balanceDue, paymentStatus: paymentStatusOf(purchase.total, balanceDue) } },
    { returnDocument: 'after', session, timestamps: false },
  ).lean();
  if (!updated) throw ApiError.conflict(CHANGED);
  return updated;
}

/** Spreads a payment to a supplier over their unpaid purchases, oldest first. */
export async function allocateSupplierOldestFirst(companyId, amount, session) {
  const open = await Purchase.find({ company: companyId, status: DOC_STATUS.ACTIVE, balanceDue: { $gt: 0 } })
    .sort({ date: 1, _id: 1 })
    .select('purchaseNo invoiceNo total paidAmount balanceDue')
    .session(session)
    .lean();
  let left = roundMoney(amount);
  const allocations = [];
  for (const purchase of open) {
    if (left <= 0) break;
    const take = roundMoney(Math.min(left, purchase.balanceDue));
    await settlePurchase(purchase, take, session);
    allocations.push({ purchase, amount: take });
    left = roundMoney(left - take);
  }
  return { allocations, left };
}

export function writeSupplierPayments(rows, ctx, session) {
  const clean = rows.filter((r) => r.amount >= 0.005);
  if (!clean.length) return [];
  return SupplierPayment.insertMany(clean.map((r) => ({ ...r, ...createdByFields(ctx) })), { session });
}
