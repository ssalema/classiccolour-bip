import mongoose from 'mongoose';
import { PAYMENT_STATUS, UNIT_VALUES } from '../constants/index.js';
import { actorFields, historySchema } from './shared.js';

const { ObjectId } = mongoose.Schema.Types;

/** Every purchase row is a product: buying stock is what a purchase is for. */
const purchaseItemSchema = new mongoose.Schema({
  product: { type: ObjectId, ref: 'Product', required: true },
  productName: { type: String, required: true, trim: true, maxlength: 150 },
  unit: { type: String, enum: UNIT_VALUES, required: true },
  qty: { type: Number, required: true, min: 0 },
  rate: { type: Number, required: true, min: 0 },
  amount: { type: Number, required: true, min: 0 },
});

const purchaseSchema = new mongoose.Schema(
  {
    purchaseNo: { type: String, required: true, trim: true, immutable: true },
    fy: { type: String, required: true, immutable: true },
    company: { type: ObjectId, ref: 'Company', required: true, immutable: true },
    companyName: { type: String, required: true, trim: true, maxlength: 120 },
    // Supplier's own invoice number; unique per supplier among active purchases (see invoiceKey).
    invoiceNo: { type: String, trim: true, maxlength: 60, default: '' },
    invoiceKey: { type: String, default: undefined },
    // Lower-cased words of company, products and invoice number, for index-backed search.
    searchWords: { type: [String], default: undefined, select: false },
    date: { type: Date, required: true },
    items: {
      type: [purchaseItemSchema],
      validate: [(v) => Array.isArray(v) && v.length > 0, 'At least one item is required'],
    },
    total: { type: Number, required: true, min: 0 },
    paidAmount: { type: Number, default: 0, min: 0 },
    balanceDue: { type: Number, default: 0, min: 0 },
    paymentStatus: { type: String, enum: Object.values(PAYMENT_STATUS), default: PAYMENT_STATUS.UNPAID },
    notes: { type: String, trim: true, maxlength: 300, default: '' },
    ...actorFields,
    history: { type: [historySchema], default: [] },
    requestId: { type: String, select: false },
  },
  { timestamps: true, versionKey: false },
);

purchaseSchema.index({ purchaseNo: 1 }, { unique: true });
purchaseSchema.index({ requestId: 1 }, { unique: true, partialFilterExpression: { requestId: { $type: 'string' } } });
// invoiceKey is set only on purchases with an invoice number; deleting a purchase frees it up.
purchaseSchema.index(
  { company: 1, invoiceKey: 1 },
  { unique: true, partialFilterExpression: { invoiceKey: { $type: 'string' } } },
);
purchaseSchema.index({ date: -1, _id: -1 });
purchaseSchema.index({ company: 1, date: -1, _id: -1 });
purchaseSchema.index({ paymentStatus: 1, date: -1, _id: -1 });
purchaseSchema.index({ 'items.product': 1, date: -1 });
purchaseSchema.index({ searchWords: 1 });

export const Purchase = mongoose.model('Purchase', purchaseSchema);
