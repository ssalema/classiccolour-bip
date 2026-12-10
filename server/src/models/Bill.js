import mongoose from 'mongoose';
import { BILL_RETENTION_DAYS, PAYMENT_MODES, PAYMENT_STATUS } from '../constants/index.js';
import { actorFields, historySchema } from './shared.js';

const { ObjectId } = mongoose.Schema.Types;

/**
 * One bill row. `product` is optional: a free-text row (e.g. a tinting charge) has no stock effect.
 * Items keep their `_id` for life, so an edit can tell a removed row from shifted rows.
 */
const billItemSchema = new mongoose.Schema({
  product: { type: ObjectId, ref: 'Product', default: null },
  description: { type: String, required: true, trim: true, maxlength: 200 },
  // Paint shade / colour code for this row, as written by the shop (optional).
  shadeNo: { type: String, trim: true, maxlength: 40, default: '' },
  qty: { type: Number, required: true, min: 0 },
  rate: { type: Number, required: true, min: 0 },
  discountPercent: { type: Number, min: 0, max: 100, default: 0 },
  amount: { type: Number, required: true, min: 0 },
});

/** CGST + SGST on the amount after all discounts. Off on bills saved before GST billing. */
const gstSchema = new mongoose.Schema(
  {
    enabled: { type: Boolean, default: false },
    // Total rate; CGST and SGST are half each.
    percent: { type: Number, min: 0, max: 100, default: 0 },
    cgstPercent: { type: Number, min: 0, max: 100, default: 0 },
    sgstPercent: { type: Number, min: 0, max: 100, default: 0 },
    cgst: { type: Number, min: 0, default: 0 },
    sgst: { type: Number, min: 0, default: 0 },
  },
  { _id: false },
);

const deliverySchema = new mongoose.Schema(
  {
    name: { type: String, trim: true, maxlength: 80, default: '' },
    phone: { type: String, trim: true, maxlength: 10, default: '' },
  },
  { _id: false },
);

const billSchema = new mongoose.Schema(
  {
    // Fixed for life: edits never renumber a bill and numbers are never reused.
    billNo: { type: String, required: true, trim: true, immutable: true },
    fy: { type: String, required: true, immutable: true },
    // The number part of billNo (12 for "CC/26-27/0012"), indexed for digit search.
    seq: { type: Number, immutable: true },
    date: { type: Date, required: true },

    customer: { type: ObjectId, ref: 'Customer', required: true, immutable: true },
    // Snapshot as printed, so old bills read the same after the customer is edited.
    customerName: { type: String, required: true, trim: true, maxlength: 120 },
    customerPhone: { type: String, required: true, trim: true, maxlength: 10 },
    customerAddress: { type: String, trim: true, maxlength: 300, default: '' },
    // Printed only on bills with GST on.
    customerGstin: { type: String, trim: true, uppercase: true, maxlength: 15, default: '' },
    customerWords: { type: [String], default: undefined, select: false },
    // Where the goods are used (a job site), per bill. Separate from the customer's own address.
    siteAddress: { type: String, trim: true, maxlength: 300, default: '' },

    deliveryPerson: { type: deliverySchema, default: () => ({}) },

    items: {
      type: [billItemSchema],
      validate: [(v) => Array.isArray(v) && v.length > 0, 'At least one item is required'],
    },
    // Gross value before any discount.
    subtotal: { type: Number, required: true, min: 0 },
    itemDiscount: { type: Number, default: 0, min: 0 },
    extraDiscount: { type: Number, default: 0, min: 0 },
    gst: { type: gstSchema, default: () => ({}) },
    // Paise added (+) or taken off (−) so the total is whole rupees; 0 when not rounded.
    roundOff: { type: Number, min: -0.99, max: 0.99, default: 0 },
    // subtotal − discounts + CGST + SGST + roundOff.
    total: { type: Number, required: true, min: 0 },

    // Settlement: cash applied to this bill + customer advance applied; the rest is still owed.
    paidAmount: { type: Number, default: 0, min: 0 },
    advanceApplied: { type: Number, default: 0, min: 0 },
    balanceDue: { type: Number, default: 0, min: 0 },
    paymentStatus: { type: String, enum: Object.values(PAYMENT_STATUS), default: PAYMENT_STATUS.UNPAID },
    // Method chosen at the counter (later payments carry their own).
    paymentMode: { type: String, enum: [...PAYMENT_MODES, ''], default: '' },

    notes: { type: String, trim: true, maxlength: 300, default: '' },

    // Recycle bin: null for live bills, the deletion time for binned ones. Deleting settles the bill
    // money first, so every live query filters on deletedAt: null.
    deletedAt: { type: Date, default: null },
    deletedBy: { type: ObjectId, ref: 'User', default: null },
    deletedByName: { type: String, default: '' },
    // Retained as a completed sale: deleted with its payments left as they were. deletedAt stays null,
    // so the TTL purge never removes it and statements keep adding up. Active lists filter on
    // retainedAt: null. It sits in the recycle bin (restorable) for BILL_RETENTION_DAYS or until
    // binClearedAt, then stays hidden for good. deletedBy / deletedByName say who removed it.
    retainedAt: { type: Date, default: null },
    binClearedAt: { type: Date, default: null },

    ...actorFields,
    history: { type: [historySchema], default: [] },
    // Idempotency key: a retried save returns the bill it already created.
    requestId: { type: String, select: false },
  },
  { timestamps: true, versionKey: false },
);

billSchema.index({ billNo: 1 }, { unique: true });
// Search by the number's digits ("12" or "0012" finds .../0012).
billSchema.index({ seq: 1 });
billSchema.index({ requestId: 1 }, { unique: true, partialFilterExpression: { requestId: { $type: 'string' } } });
// _id is the tie-breaker of every listing sort, so it is part of each index.
billSchema.index({ deletedAt: 1, date: -1, _id: -1 });
billSchema.index({ customer: 1, deletedAt: 1, date: -1, _id: -1 });
billSchema.index({ deletedAt: 1, paymentStatus: 1, date: -1, _id: -1 });
billSchema.index({ customerWords: 1 });
billSchema.index({ 'items.product': 1, date: -1 });
billSchema.index({ 'deliveryPerson.name': 1 });
// Recycle bin listing, newest deletion first.
billSchema.index({ deletedAt: -1, _id: -1 });
billSchema.index({ retainedAt: -1, _id: -1 }, { partialFilterExpression: { retainedAt: { $type: 'date' } } });
// MongoDB purges binned bills on its own; documents with deletedAt: null never expire.
billSchema.index({ deletedAt: 1 }, { expireAfterSeconds: BILL_RETENTION_DAYS * 24 * 60 * 60, name: 'deletedAt_ttl' });

export const Bill = mongoose.model('Bill', billSchema);
