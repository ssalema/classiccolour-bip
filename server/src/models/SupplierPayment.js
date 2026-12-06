import mongoose from 'mongoose';
import { PAYMENT_MODES } from '../constants/index.js';
import { actorFields } from './shared.js';

const { ObjectId } = mongoose.Schema.Types;

/** Money paid to a supplier against one purchase. A voided payment stays for the record. */
const supplierPaymentSchema = new mongoose.Schema(
  {
    company: { type: ObjectId, ref: 'Company', required: true },
    purchase: { type: ObjectId, ref: 'Purchase', required: true },
    purchaseNo: { type: String, default: '' },
    invoiceNo: { type: String, default: '' },
    amount: { type: Number, required: true, min: 0.01 },
    mode: { type: String, enum: PAYMENT_MODES, required: true },
    reference: { type: String, trim: true, maxlength: 80, default: '' },
    date: { type: Date, required: true },
    note: { type: String, trim: true, maxlength: 300, default: '' },
    batchId: { type: String, required: true },
    voidedAt: { type: Date, default: null },
    voidedByName: { type: String, default: '' },
    ...actorFields,
    requestId: { type: String, select: false },
  },
  { timestamps: true, versionKey: false },
);

supplierPaymentSchema.index({ company: 1, date: -1, _id: -1 });
supplierPaymentSchema.index({ purchase: 1, voidedAt: 1 });
supplierPaymentSchema.index({ date: -1, voidedAt: 1 });
supplierPaymentSchema.index({ requestId: 1 }, { unique: true, partialFilterExpression: { requestId: { $type: 'string' } } });

export const SupplierPayment = mongoose.model('SupplierPayment', supplierPaymentSchema);
