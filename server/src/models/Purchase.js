import mongoose from 'mongoose';
import { PAYMENT_STATUS } from '../constants/index.js';
import { actorFields, historySchema } from './shared.js';

const { ObjectId } = mongoose.Schema.Types;

/** Every purchase row is a product: buying stock is what a purchase is for. */
const purchaseItemSchema = new mongoose.Schema({
  product: { type: ObjectId, ref: 'Product', required: true },
  productName: { type: String, required: true, trim: true, maxlength: 150 },
  qty: { type: Number, required: true, min: 0 },
  rate: { type: Number, required: true, min: 0 },
  // Older purchases took a % off the row; new ones take a rupee amount off the whole row.
  discountPercent: { type: Number, min: 0, max: 100, default: 0 },
  discountAmount: { type: Number, min: 0, default: 0 },
  // Unit cost after the row discount, before GST: what the stock is valued at.
  netRate: { type: Number, min: 0 },
  // qty × rate less the row discount (% first, then the rupee amount): the row's taxable value.
  amount: { type: Number, required: true, min: 0 },
  // This row's GST: total rate, charged as half CGST and half SGST on `amount`. 0 when the
  // purchase has GST off; absent on purchases saved before GST was charged per product.
  gstPercent: { type: Number, min: 0, max: 100 },
  cgst: { type: Number, min: 0 },
  sgst: { type: Number, min: 0 },
  // cgst + sgst.
  taxAmount: { type: Number, min: 0 },
});

/**
 * CGST + SGST charged on the purchase. `itemWise` purchases charge each row its own rate, and
 * cgst / sgst here are the sums of the rows; older ones charged one rate on the whole amount.
 */
const gstSchema = new mongoose.Schema({
  enabled: { type: Boolean, default: false },
  itemWise: { type: Boolean, default: false },
  // Total rate; CGST and SGST are half each. Item-wise: the rate when every row has the same one, else 0.
  percent: { type: Number, min: 0, max: 100, default: 0 },
  cgstPercent: { type: Number, min: 0, max: 100, default: 0 },
  sgstPercent: { type: Number, min: 0, max: 100, default: 0 },
  cgst: { type: Number, min: 0, default: 0 },
  sgst: { type: Number, min: 0, default: 0 },
}, { _id: false });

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
    // Gross value (qty × rate) and the row discounts taken off it.
    subtotal: { type: Number, min: 0 },
    discount: { type: Number, min: 0, default: 0 },
    gst: { type: gstSchema, default: () => ({}) },
    // Paise added (+) or taken off (−) so the total is whole rupees; 0 when not rounded.
    roundOff: { type: Number, min: -0.99, max: 0.99, default: 0 },
    // subtotal − discount + CGST + SGST + roundOff (item-wise: CGST / SGST are the rows' sums).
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
