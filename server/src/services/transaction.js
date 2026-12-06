import mongoose from 'mongoose';
import { supportsTransactions } from '../config/db.js';

/**
 * Runs `work(session)` inside a MongoDB transaction. The driver retries the whole callback on
 * transient errors (write conflicts between two counters billing the same product), so `work`
 * must only touch the database through `session` and keep side effects (cache, logs, uploads)
 * for after it resolves. On a standalone server (no transactions) it runs with `session = null`.
 */
export async function runInTransaction(work) {
  if (!supportsTransactions()) return work(null);

  const session = await mongoose.startSession();
  try {
    let result;
    await session.withTransaction(
      async () => {
        result = await work(session);
      },
      { readPreference: 'primary', readConcern: { level: 'snapshot' }, writeConcern: { w: 'majority' } },
    );
    return result;
  } finally {
    await session.endSession();
  }
}

/** True for a duplicate-key error on the given field. */
export const isDuplicateKey = (err, field) =>
  err?.code === 11000 && (!field || Object.keys(err.keyPattern ?? err.keyValue ?? {}).includes(field));
