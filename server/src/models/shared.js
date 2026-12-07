import mongoose from 'mongoose';

const { ObjectId, Mixed } = mongoose.Schema.Types;

/** A Cloudinary image reference. */
export const assetSchema = new mongoose.Schema(
  {
    url: { type: String, default: '' },
    publicId: { type: String, default: '' },
  },
  { _id: false },
);

/** One changed field of an edit. */
const changeSchema = new mongoose.Schema(
  {
    field: { type: String, required: true },
    label: { type: String, required: true },
    from: { type: Mixed, default: null },
    to: { type: Mixed, default: null },
  },
  { _id: false },
);

/** One saved edit. Entries are only ever appended, never rewritten. */
export const historySchema = new mongoose.Schema(
  {
    at: { type: Date, required: true },
    by: { type: ObjectId, ref: 'User', default: null },
    // Name at the time of the edit, so the history reads the same after a rename.
    byName: { type: String, trim: true, default: '' },
    action: { type: String, default: 'edit' },
    note: { type: String, trim: true, maxlength: 300, default: '' },
    changes: { type: [changeSchema], default: [] },
    // Idempotency key, so a retried save is not refused as a conflict.
    requestId: { type: String },
  },
  { versionKey: false },
);

/** Reference from a stock movement / price change to the document that caused it. */
export const refSchema = new mongoose.Schema(
  {
    kind: { type: String, enum: ['Bill', 'Purchase', null], default: null },
    id: { type: ObjectId, default: null },
    no: { type: String, default: '' },
  },
  { _id: false },
);

/** Who did something, with the display name kept as it was. */
export const actorFields = {
  createdBy: { type: ObjectId, ref: 'User', default: null },
  createdByName: { type: String, trim: true, default: '' },
};
