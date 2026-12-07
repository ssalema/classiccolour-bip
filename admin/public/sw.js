// Service worker (see src/registerSW.js). Caches only the shell, build assets and config.js;
// API calls always go to the network so data is never stale.
const CACHE = 'classic-colour-shell-v1';
const SHELL = '/';
// On a slow connection, page loads fall back to the cached shell after this long.
const NAVIGATION_TIMEOUT_MS = 3000;
// Set when a new shell arrived while a page ran the old one; old assets are pruned later.
const PRUNE_PENDING = '/__sw-prune-pending';

const noop = () => undefined;

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.add(new Request(SHELL, { cache: 'reload' })))
      .catch(noop)
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

/**
 * Saves a fresh shell and, after a deploy, drops assets it no longer uses. If the page got the old
 * cached shell, pruning waits for the next fresh load since that page still needs the old assets.
 */
async function updateShell(response, servedFresh) {
  const cache = await caches.open(CACHE);
  const html = await response.clone().text();
  const previous = await cache.match(SHELL);
  const changed = previous && (await previous.text()) !== html;
  await cache.put(SHELL, response);
  if (!changed && !(await cache.match(PRUNE_PENDING))) return;
  if (!servedFresh()) {
    await cache.put(PRUNE_PENDING, new Response(''));
    return;
  }
  await cache.delete(PRUNE_PENDING);

  const keep = new Set([...html.matchAll(/\/assets\/[^"'\s)]+/g)].map((m) => m[0]));
  const requests = await cache.keys();
  await Promise.all(
    requests
      .filter((req) => {
        const path = new URL(req.url).pathname;
        return path.startsWith('/assets/') && !keep.has(path);
      })
      .map((req) => cache.delete(req)),
  );
}

/** Network first, but a slow network falls back to the cached shell (the fresh one is still saved). */
function handleNavigation(event) {
  let saved = Promise.resolve();
  let networkDone = false;
  let servedCached = false;
  const network = fetch(event.request).then((response) => {
    networkDone = true;
    if (response.ok) saved = updateShell(response.clone(), () => !servedCached).catch(noop);
    return response;
  });
  event.waitUntil(network.then(() => saved, noop));

  const slow = new Promise((resolve) => {
    setTimeout(resolve, NAVIGATION_TIMEOUT_MS);
  }).then(() =>
    caches.match(SHELL).then((cached) => {
      if (!cached || networkDone) return network;
      servedCached = true;
      return cached;
    }),
  );

  event.respondWith(
    Promise.race([network, slow]).catch(() =>
      caches.match(SHELL).then((cached) => {
        if (!cached) return Response.error();
        servedCached = true;
        return cached;
      }),
    ),
  );
}

/** Serves the cached copy at once and refreshes it for the next load. */
function staleWhileRevalidate(event) {
  const { request } = event;
  let saved = Promise.resolve();
  const network = fetch(request).then((response) => {
    if (response.ok) {
      const copy = response.clone();
      saved = caches.open(CACHE).then((cache) => cache.put(request, copy)).catch(noop);
    }
    return response;
  });
  event.waitUntil(network.then(() => saved, noop));
  event.respondWith(caches.match(request).then((cached) => cached ?? network));
}

/** Build output is content-hashed, so a hit is always current. */
function cacheFirst(event) {
  const { request } = event;
  event.respondWith(
    caches.match(request).then(
      (cached) =>
        cached ??
        fetch(request).then((response) => {
          // A missing asset can come back as the SPA's index.html (200): never cache that as a script.
          const isHtml = (response.headers.get('content-type') ?? '').includes('text/html');
          if (response.ok && !isHtml) {
            const copy = response.clone();
            caches.open(CACHE).then((cache) => cache.put(request, copy)).catch(noop);
          }
          return response;
        }),
    ),
  );
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api')) return;

  if (request.mode === 'navigate') return handleNavigation(event);
  // Runtime config stays editable on the server; an edit takes effect from the next page load.
  if (url.pathname === '/config.js') return staleWhileRevalidate(event);
  if (url.pathname.startsWith('/assets/')) return cacheFirst(event);
  return undefined;
});
