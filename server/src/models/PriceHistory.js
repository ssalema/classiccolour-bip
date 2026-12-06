import mongoose from 'mongoose';
import { refSchema } from './shared.js';

const { ObjectId } = mongoose.Schema.Types;

/** Purchase-cost and selling-price changes of a product, append-only. */
const priceHistorySchema = new mongoose.Schema(
  {
    product: { type: ObjectId, ref: 'Product', required: true },
    field: { type: String, enum: ['purchasePrice', 'sellingPrice'], required: true },
    from: { type: Number, default: 0 },
    to: { type: Number, required: true },
    // purchase | purchase_edit | purchase_delete | manual
    source: { type: String, required: true },
    ref: { type: refSchema, default: () => ({}) },
    by: { type: ObjectId, ref: 'User', default: null },
    byName: { type: String, default: '' },
  },
  { timestamps: { createdAt: true, updatedAt: false }, versionKey: false },
);

priceHistorySchema.index({ product: 1, createdAt: -1, _id: -1 });

export const PriceHistory = mongoose.model('PriceHistory', priceHistorySchema);
