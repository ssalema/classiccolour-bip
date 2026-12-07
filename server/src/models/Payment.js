import mongoose from 'mongoose';
import { LEDGER_MODE, PAYMENT_KIND, PAYMENT_MODES } from '../constants/index.js';
import { actorFields } from './shared.js';

const { ObjectId } = mongoose.Schema.Types;

/**
 * Customer money ledger, append-only: a correction is a new row with a negative amount.
 * Real money uses cash/upi/card/bank; internal moves use `adjustment` or `advance`.
 */
const paymentSchema = new mongoose.Schema(
  {
    customer: { type: ObjectId, ref: 'Customer', required: true },
    bill: { type: ObjectId, ref: 'Bill', default: null },
    billNo: { type: String, default: '' },
    kind: { type: String, enum: Object.values(PAYMENT_KIND), required: true },
    amount: { type: Number, required: true },
    mode: { type: String, enum: [...PAYMENT_MODES, ...Object.values(LEDGER_MODE)], required: true },
    // What produced the row, e.g. billing, bill_edit, refund, apply_advance.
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
