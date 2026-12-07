import mongoose from 'mongoose';
import { MOVEMENT_TYPES } from '../constants/index.js';
import { refSchema } from './shared.js';

const { ObjectId } = mongoose.Schema.Types;

/** Every change to a product's stock, append-only. Stock can always be verified from these rows. */
const stockMovementSchema = new mongoose.Schema(
  {
    product: { type: ObjectId, ref: 'Product', required: true },
    type: { type: String, enum: MOVEMENT_TYPES, required: true },
    // Signed: positive adds stock, negative removes it.
    qty: { type: Number, required: true },
    balanceAfter: { type: Number, required: true },
    unitCost: { type: Number, default: null },
    ref: { type: refSchema, default: () => ({}) },
    note: { type: String, trim: true, maxlength: 300, default: '' },
    by: { type: ObjectId, ref: 'User', default: null },
    byName: { type: String, default: '' },
    // Idempotency key of a manual adjustment: a retried request adjusts stock once.
    requestId: { type: String, select: false },
  },
  { timestamps: { createdAt: true, updatedAt: false }, versionKey: false },
);

stockMovementSchema.index({ product: 1, createdAt: -1, _id: -1 });
stockMovementSchema.index({ 'ref.id': 1 });
stockMovementSchema.index({ requestId: 1 }, { unique: true, partialFilterExpression: { requestId: { $type: 'string' } } });

export const StockMovement = mongoose.model('StockMovement', stockMovementSchema);
