/**
 * In-process LRU cache for aggregates (dashboards, list summaries).
 * Entries are tagged by business area, so a write clears only the areas it changed.
 */
export const TAGS = Object.freeze({
  /** Bills, customer payments and customers. */
  SALES: 'sales',
  /** Purchases, supplier payments and companies. */
  PURCHASES: 'purchases',
  /** Products: stock, prices, names, images. */
  STOCK: 'stock',
});

const TTL_MS = 5 * 60 * 1000;
// Summaries are keyed by filters (including search text), so cap the number of entries.
const MAX_ENTRIES = 500;
const entries = new Map();

/** Caches `compute()` under `key` until its TTL ends or a write clears one of its `tags`. */
export function cached(key, compute, tags = Object.values(TAGS)) {
  const hit = entries.get(key);
  if (hit && hit.expiresAt > Date.now()) {
    // Re-insert so Map order tracks recency (oldest first).
    entries.delete(key);
    entries.set(key, hit);
    return hit.promise;
  }

  entries.delete(key);
  while (entries.size >= MAX_ENTRIES) entries.delete(entries.keys().next().value);
  const promise = compute();
  entries.set(key, { promise, expiresAt: Date.now() + TTL_MS, tags: new Set(tags) });
  // Never cache a failure.
  promise.catch(() => entries.get(key)?.promise === promise && entries.delete(key));
  return promise;
}

/** Drops cached aggregates for the changed areas; with no tags, drops everything. */
export function invalidateCache(...tags) {
  if (!tags.length) {
    entries.clear();
    return;
  }
  for (const [key, entry] of entries) {
    if (tags.some((t) => entry.tags.has(t))) entries.delete(key);
  }
}
