import mongoose from 'mongoose';
import { searchWords } from '../utils/query.js';

const statsSchema = new mongoose.Schema(
  {
    billCount: { type: Number, default: 0 },
    totalBilled: { type: Number, default: 0 },
    // Settled against bills: cash payments plus advance applied.
    totalPaid: { type: Number, default: 0 },
    outstanding: { type: Number, default: 0 },
  },
  { _id: false },
);

const customerSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, minlength: 1, maxlength: 120 },
    // 10-digit local contact number: the customer's identity at the counter.
    phone: { type: String, required: true, trim: true, match: /^\d{10}$/ },
    address: { type: String, trim: true, maxlength: 300, default: '' },
    gstin: { type: String, trim: true, uppercase: true, maxlength: 15, default: '' },
    notes: { type: String, trim: true, maxlength: 300, default: '' },
    // Words of name + phone, so search is an index seek instead of a scan.
    nameWords: { type: [String], default: undefined, select: false },
    // Money held for the customer (advance / credit). Never negative.
    advanceBalance: { type: Number, default: 0, min: 0 },
    // Dues carried over from before the app, entered when the customer is added (never edited).
    openingBalance: { type: Number, default: 0, min: 0 },
    // What is still unpaid of it; part of stats.outstanding and settled before any bill.
    openingDue: { type: Number, default: 0, min: 0 },
    stats: { type: statsSchema, default: () => ({}) },
    lastBillAt: { type: Date, default: null },
  },
  { timestamps: true, versionKey: false },
);

customerSchema.index({ phone: 1 }, { unique: true });
customerSchema.index({ nameWords: 1 });
customerSchema.index({ createdAt: -1, _id: -1 });
// List sorts "Name" and "Highest sales".
customerSchema.index({ name: 1, _id: 1 }, { collation: { locale: 'en', strength: 2 } });
customerSchema.index({ 'stats.totalBilled': -1, _id: -1 });
customerSchema.index({ 'stats.outstanding': -1, _id: -1 });
customerSchema.index({ advanceBalance: -1, _id: -1 });
customerSchema.index({ lastBillAt: -1, _id: -1 });

customerSchema.pre('validate', function setWords() {
  this.nameWords = searchWords(this.name, this.phone);
});

export const Customer = mongoose.model('Customer', customerSchema);
