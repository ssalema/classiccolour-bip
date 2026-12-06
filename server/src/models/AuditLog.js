import mongoose from 'mongoose';

const { ObjectId, Mixed } = mongoose.Schema.Types;

/** Who changed what and when: money, stock, settings and user changes. Append-only. */
const auditLogSchema = new mongoose.Schema(
  {
    action: { type: String, required: true }, // e.g. bill.create, stock.adjust, user.update
    entity: { type: String, required: true }, // Bill, Purchase, Product, Customer, …
    entityId: { type: ObjectId, default: null },
    label: { type: String, default: '' }, // human reference, e.g. "CC/26-27/0001"
    summary: { type: String, default: '' },
    meta: { type: Mixed, default: null },
    by: { type: ObjectId, ref: 'User', default: null },
    byName: { type: String, default: '' },
    ip: { type: String, default: '' },
  },
  { timestamps: { createdAt: true, updatedAt: false }, versionKey: false },
);

auditLogSchema.index({ createdAt: -1, _id: -1 });
auditLogSchema.index({ entity: 1, entityId: 1, createdAt: -1 });
auditLogSchema.index({ by: 1, createdAt: -1 });

export const AuditLog = mongoose.model('AuditLog', auditLogSchema);
