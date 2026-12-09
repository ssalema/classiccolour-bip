import mongoose from 'mongoose';
import { STOCK_LEVEL } from '../constants/index.js';
import { searchWords } from '../utils/query.js';
import { actorFields, assetSchema } from './shared.js';

const productSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, minlength: 1, maxlength: 150 },
    nameWords: { type: [String], default: undefined, select: false },
    // Quantity on hand, rounded to 3 dp. Changed only through the inventory service.
    stock: { type: Number, default: 0 },
    // Derived from stock and threshold on every change, so alerts are an index lookup.
    stockLevel: { type: String, enum: Object.values(STOCK_LEVEL), default: STOCK_LEVEL.OUT },
    lowStockThreshold: { type: Number, min: 0, default: 5 },
    // Latest purchase cost (set by purchases). Selling price is only ever changed by a person.
    purchasePrice: { type: Number, min: 0, default: 0 },
    sellingPrice: { type: Number, min: 0, default: 0 },
    // GST % (total; half CGST, half SGST) filled into GST purchases. 0 = not set. Set by hand or by
    // the first GST purchase of the product.
    gstPercent: { type: Number, min: 0, max: 100, default: 0 },
    image: { type: assetSchema, default: () => ({}) },
    isActive: { type: Boolean, default: true },
    lastPurchaseAt: { type: Date, default: null },
    ...actorFields,
  },
  { timestamps: true, versionKey: false },
);

productSchema.index({ name: 1 }, { unique: true, collation: { locale: 'en', strength: 2 } });
productSchema.index({ nameWords: 1 });
productSchema.index({ isActive: 1, stockLevel: 1, name: 1 });
productSchema.index({ createdAt: -1, _id: -1 });

/** Stock level for a quantity and threshold. */
export const stockLevelOf = (stock, threshold) => {
  if (stock <= 0) return STOCK_LEVEL.OUT;
  if (stock <= threshold) return STOCK_LEVEL.LOW;
  return STOCK_LEVEL.OK;
};

/** Pipeline expression computing stockLevel from the document's own stock and threshold. */
export const stockLevelExpr = {
  $switch: {
    branches: [
      { case: { $lte: ['$stock', 0] }, then: STOCK_LEVEL.OUT },
      { case: { $lte: ['$stock', '$lowStockThreshold'] }, then: STOCK_LEVEL.LOW },
    ],
    default: STOCK_LEVEL.OK,
  },
};

productSchema.pre('validate', function derive() {
  this.nameWords = searchWords(this.name);
  this.stockLevel = stockLevelOf(this.stock, this.lowStockThreshold);
});

export const Product = mongoose.model('Product', productSchema);
