import mongoose from 'mongoose';
import { searchWords } from '../utils/query.js';

const statsSchema = new mongoose.Schema(
  {
    purchaseCount: { type: Number, default: 0 },
    totalPurchased: { type: Number, default: 0 },
    totalPaid: { type: Number, default: 0 },
    outstanding: { type: Number, default: 0 },
  },
  { _id: false },
);

/** A supplier (Asian Paints, Berger, Nerolac, …). */
const companySchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, minlength: 2, maxlength: 120 },
    gstin: { type: String, trim: true, uppercase: true, maxlength: 15, default: '' },
    notes: { type: String, trim: true, maxlength: 300, default: '' },
    nameWords: { type: [String], default: undefined, select: false },
    stats: { type: statsSchema, default: () => ({}) },
    lastPurchaseAt: { type: Date, default: null },
  },
  { timestamps: true, versionKey: false },
);

companySchema.index({ name: 1 }, { unique: true, collation: { locale: 'en', strength: 2 } });
companySchema.index({ nameWords: 1 });
companySchema.index({ createdAt: -1, _id: -1 });
companySchema.index({ 'stats.outstanding': -1, _id: -1 });
companySchema.index({ 'stats.totalPurchased': -1, _id: -1 });

companySchema.pre('validate', function setWords() {
  this.nameWords = searchWords(this.name);
});

export const Company = mongoose.model('Company', companySchema);
