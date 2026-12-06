/** In-process cache for aggregates (dashboards, list summaries), cleared on every write. */
const TTL_MS = 5 * 60 * 1000;
// Summaries are keyed by filters (including search text), so cap the number of entries.
const MAX_ENTRIES = 500;
const entries = new Map();

export function cached(key, compute) {
  const hit = entries.get(key);
  if (hit && hit.expiresAt > Date.now()) return hit.promise;

  if (entries.size >= MAX_ENTRIES) entries.clear();
  const promise = compute();
  entries.set(key, { promise, expiresAt: Date.now() + TTL_MS });
  // Never cache a failure.
  promise.catch(() => entries.get(key)?.promise === promise && entries.delete(key));
  return promise;
}

/** Drops every cached aggregate. Called after any write that changes money, stock or counts. */
export function invalidateCache() {
  entries.clear();
}
