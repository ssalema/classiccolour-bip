import { defaultShouldDehydrateQuery, dehydrate, hydrate } from '@tanstack/react-query';

// Saves the query cache in sessionStorage so a reload shows the last data at once.
// Cleared on sign-out; dropped if from an older build or older than MAX_AGE_MS.
const STORAGE_KEY = 'cc.queryCache';
const MAX_AGE_MS = 12 * 60 * 60 * 1000;
const SAVE_DELAY_MS = 1000;
// Keep only the latest queries: each page/filter adds one, and saving runs on the main thread.
const MAX_PERSISTED_QUERIES = 30;

// Settings have their own localStorage copy; the next bill number must always be fresh; ledger
// reports can be very large and are always rebuilt from the latest transactions.
const shouldPersist = (query) =>
  defaultShouldDehydrateQuery(query)
  && query.queryKey[0] !== 'settings'
  && query.queryKey[1] !== 'next-number'
  && !(query.queryKey[0] === 'ledgers' && query.queryKey[1] === 'report');

export function clearPersistedQueries() {
  try {
    sessionStorage.removeItem(STORAGE_KEY);
  } catch {
    // Storage unavailable: nothing was persisted.
  }
}

/** Loads the saved cache into `queryClient`. Everything restored is marked stale, so it refetches on use. */
export function restoreQueryCache(queryClient) {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return;
    const { build, savedAt, state } = JSON.parse(raw);
    if (build !== __APP_BUILD__ || Date.now() - savedAt > MAX_AGE_MS) {
      clearPersistedQueries();
      return;
    }
    hydrate(queryClient, state);
    queryClient.invalidateQueries({ refetchType: 'none' });
  } catch {
    // Corrupt or unreadable: start with an empty cache.
    clearPersistedQueries();
  }
}

/** Saves the cache (debounced) whenever it changes, and once more when the page is hidden. */
export function persistQueryCache(queryClient) {
  let timer = null;
  const save = () => {
    clearTimeout(timer);
    timer = null;
    try {
      const recent = new Set(
        queryClient
          .getQueryCache()
          .getAll()
          .filter(shouldPersist)
          .sort((a, b) => b.state.dataUpdatedAt - a.state.dataUpdatedAt)
          .slice(0, MAX_PERSISTED_QUERIES)
          .map((q) => q.queryHash),
      );
      const state = dehydrate(queryClient, { shouldDehydrateQuery: (q) => recent.has(q.queryHash) });
      sessionStorage.setItem(STORAGE_KEY, JSON.stringify({ build: __APP_BUILD__, savedAt: Date.now(), state }));
    } catch {
      // Quota exceeded or storage blocked: the app works the same, reloads are just not instant.
    }
  };

  queryClient.getQueryCache().subscribe(() => {
    if (!timer) timer = setTimeout(save, SAVE_DELAY_MS);
  });
  window.addEventListener('pagehide', save);
}
