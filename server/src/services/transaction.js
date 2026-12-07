import mongoose from 'mongoose';
import { supportsTransactions } from '../config/db.js';

/**
 * Runs `work(session)` in a MongoDB transaction. The driver may retry the whole callback, so keep
 * side effects (cache, logs, uploads) until after it resolves. Without transactions, session = null.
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

/**
 * `runInTransaction` with an idempotency key: if a repeated request fails but its key is already
 * saved, it is reported as a duplicate instead of an error, so money is never entered twice.
 */
export async function runOnceInTransaction(requestId, isRecorded, work) {
  try {
    return { duplicate: false, result: await runInTransaction(work) };
  } catch (err) {
    if (requestId && (await isRecorded(requestId))) return { duplicate: true };
    throw err;
  }
}

/** True for a duplicate-key error on the given field. */
export const isDuplicateKey = (err, field) =>
  err?.code === 11000 && (!field || Object.keys(err.keyPattern ?? err.keyValue ?? {}).includes(field));
