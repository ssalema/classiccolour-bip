import { AuditLog } from '../models/AuditLog.js';

/** Who is acting in this request, stamped on every record the services write. */
export function actorContext(req) {
  return {
    user: req.user ? { id: req.user.id, username: req.user.username, name: req.user.name } : null,
    ip: req.ip ?? '',
  };
}

/** Fields stamped on records created by `ctx`. */
export const createdByFields = (ctx) => ({ createdBy: ctx.user?.id ?? null, createdByName: ctx.user?.name ?? '' });

const auditRow = (ctx, { action, entity, entityId = null, label = '', summary = '', meta = null }) => ({
  action, entity, entityId, label, summary, meta, by: ctx.user?.id ?? null, byName: ctx.user?.name ?? '', ip: (ctx.ip ?? '').slice(0, 60),
});

/** Writes one audit entry, inside the caller's transaction when given a session. */
export async function audit(ctx, entry, session = null) {
  await AuditLog.insertMany([auditRow(ctx, entry)], { session });
}

/** Writes several audit entries in one round trip. */
export async function auditMany(ctx, entries, session = null) {
  if (entries.length) await AuditLog.insertMany(entries.map((e) => auditRow(ctx, e)), { session });
}
