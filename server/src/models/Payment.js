import mongoose from 'mongoose';
import { LEDGER_MODE, PAYMENT_KIND, PAYMENT_MODES } from '../constants/index.js';
import { actorFields } from './shared.js';

const { ObjectId } = mongoose.Schema.Types;

/**
 * Customer money ledger. Rows are append-only; a correction is a new row with a negative amount.
 *  - bill_payment     money settled against a bill (negative = moved off a bill)
 *  - advance_deposit  money added to the customer's advance balance
 *  - advance_applied  advance used to settle a bill (negative = returned to advance)
 *  - advance_refund   advance paid back to the customer
 * Real money uses cash/upi/card/bank; internal transfers use `adjustment`, advance use `advance`.
 */
const paymentSchema = new mongoose.Schema(
  {
    customer: { type: ObjectId, ref: 'Customer', required: true },
    bill: { type: ObjectId, ref: 'Bill', default: null },
    billNo: { type: String, default: '' },
    kind: { type: String, enum: Object.values(PAYMENT_KIND), required: true },
    amount: { type: Number, required: true },
    mode: { type: String, enum: [...PAYMENT_MODES, ...Object.values(LEDGER_MODE)], required: true },
    // What produced the row: billing, bill_payment, customer_payment, bill_edit, bill_cancel, refund, apply_advance.
    source: { type: String, required: true },
    date: { type: Date, required: true },
    note: { type: String, trim: true, maxlength: 300, default: '' },
    // Rows written by one action share a batch id (e.g. one customer payment split over several bills).
    batchId: { type: String, required: true },
    ...actorFields,
    requestId: { type: String, select: false },
  },
  { timestamps: true, versionKey: false },
);

paymentSchema.index({ customer: 1, date: -1, _id: -1 });
paymentSchema.index({ bill: 1, date: -1 });
paymentSchema.index({ date: -1, kind: 1, mode: 1 });
paymentSchema.index({ batchId: 1 });
paymentSchema.index({ requestId: 1 }, { unique: true, partialFilterExpression: { requestId: { $type: 'string' } } });

export const Payment = mongoose.model('Payment', paymentSchema);
