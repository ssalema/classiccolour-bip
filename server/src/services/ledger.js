import crypto from 'node:crypto';
import { Customer } from '../models/Customer.js';
import { Company } from '../models/Company.js';
import { Payment } from '../models/Payment.js';
import { ApiError } from '../utils/ApiError.js';
import { incrementStage } from '../utils/money.js';
import { createdByFields } from './audit.js';

export const newBatchId = () => crypto.randomUUID();

const ADVANCE_CHANGED = "The customer's advance balance changed while this was being saved. Please try again.";
const OPENING_CHANGED = "The customer's opening balance changed while this was being saved. Please try again.";

/**
 * Changes a customer's running balances in one atomic update.
 * Spending advance only matches while enough is left, so the balance can never go negative.
 */
export async function adjustCustomer(customerId, deltas, session, { lastBillAt } = {}) {
  const inc = incrementStage({
    advanceBalance: deltas.advance ?? 0,
    openingDue: deltas.openingDue ?? 0,
    'stats.billCount': deltas.billCount ?? 0,
    'stats.totalBilled': deltas.totalBilled ?? 0,
    'stats.totalPaid': deltas.totalPaid ?? 0,
    'stats.outstanding': deltas.outstanding ?? 0,
  });
  const pipeline = [];
  if (inc) pipeline.push(inc);
  if (lastBillAt) pipeline.push({ $set: { lastBillAt: { $max: [{ $ifNull: ['$lastBillAt', lastBillAt] }, lastBillAt] } } });
  if (!pipeline.length) return null;

  const filter = { _id: customerId };
  if ((deltas.advance ?? 0) < 0) filter.advanceBalance = { $gte: -deltas.advance - 0.004 };
  if ((deltas.openingDue ?? 0) < 0) filter.openingDue = { $gte: -deltas.openingDue - 0.004 };

  const doc = await Customer.findOneAndUpdate(filter, pipeline, {
    returnDocument: 'after',
    session,
    updatePipeline: true,
  }).lean();
  if (!doc) {
    if ((deltas.advance ?? 0) < 0) throw ApiError.conflict(ADVANCE_CHANGED);
    if ((deltas.openingDue ?? 0) < 0) throw ApiError.conflict(OPENING_CHANGED);
    throw ApiError.notFound('Customer not found');
  }
  return doc;
}

/** Appends customer ledger rows (signed amounts), all stamped with the acting user. */
export async function writePayments(rows, ctx, session) {
  const clean = rows.filter((r) => Math.abs(r.amount) >= 0.005);
  if (!clean.length) return [];
  return Payment.insertMany(
    clean.map((r) => ({ ...r, ...createdByFields(ctx) })),
    { session },
  );
}

/** Changes a supplier's running balances in one atomic update. */
export async function adjustCompany(companyId, deltas, session, { lastPurchaseAt } = {}) {
  const inc = incrementStage({
    'stats.purchaseCount': deltas.purchaseCount ?? 0,
    'stats.totalPurchased': deltas.totalPurchased ?? 0,
    'stats.totalPaid': deltas.totalPaid ?? 0,
    'stats.outstanding': deltas.outstanding ?? 0,
  });
  const pipeline = [];
  if (inc) pipeline.push(inc);
  if (lastPurchaseAt) {
    pipeline.push({ $set: { lastPurchaseAt: { $max: [{ $ifNull: ['$lastPurchaseAt', lastPurchaseAt] }, lastPurchaseAt] } } });
  }
  if (!pipeline.length) return null;
  const doc = await Company.findOneAndUpdate({ _id: companyId }, pipeline, {
    returnDocument: 'after',
    session,
    updatePipeline: true,
  }).lean();
  if (!doc) throw ApiError.notFound('Company not found');
  return doc;
}
