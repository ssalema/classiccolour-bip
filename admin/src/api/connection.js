import { API_BASE_URL } from '../config/constants';

// Tells a bad internet connection apart from a slow or down server, so errors blame the right one.
// Uses recent API timings (Server-Timing header) and, on failure, a quick check of this site and the API.

/** Internet time of an API call above this (median of recent calls) means a slow connection. */
const SLOW_LINK_MS = 2500;
/** Only calls from the last minute count: a connection can recover. */
const SAMPLE_WINDOW_MS = 60_000;
const MAX_SAMPLES = 8;
/** Each check request gives up after this long. */
const PROBE_TIMEOUT_MS = 5000;
/** Loading a tiny file from this site slower than this means a slow connection. */
const SLOW_PROBE_MS = 2000;
/** Failures that arrive together share one check. */
const CHECK_REUSE_MS = 10_000;

// Chromium's estimate from recent traffic: "3g" already means a round trip of 270 ms+ and under 0.7 Mbps.
const WEAK_TYPES = ['slow-2g', '2g', '3g'];

let samples = [];

/** Records how much of an API call's `totalMs` was spent on the internet rather than on the server. */
export function recordTiming(totalMs, headers) {
  const header = typeof headers?.get === 'function' ? headers.get('server-timing') : headers?.['server-timing'];
  const serverMs = Number(/\bdur=([\d.]+)/.exec(header ?? '')?.[1]);
  if (!Number.isFinite(serverMs) || !Number.isFinite(totalMs)) return;
  const now = Date.now();
  samples = [...samples.filter((s) => now - s.at < SAMPLE_WINDOW_MS), { at: now, ms: Math.max(0, totalMs - serverMs) }].slice(-MAX_SAMPLES);
}

function recentLinkMs() {
  const now = Date.now();
  const recent = samples.filter((s) => now - s.at < SAMPLE_WINDOW_MS).map((s) => s.ms).sort((a, b) => a - b);
  return recent.length >= 2 ? recent[Math.floor(recent.length / 2)] : null;
}

export const isOffline = () => typeof navigator !== 'undefined' && navigator.onLine === false;

/** Whether the connection is known to be slow, from the browser's estimate or from recent API calls. */
export function isSlowConnection() {
  if (WEAK_TYPES.includes(globalThis.navigator?.connection?.effectiveType)) return true;
  return (recentLinkMs() ?? 0) > SLOW_LINK_MS;
}

/** One request: `ok` (any answer), `error` (no answer), `timeout` (no answer in time), plus status and time. */
async function probe(url) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), PROBE_TIMEOUT_MS);
  const start = performance.now();
  try {
    const response = await fetch(url, { cache: 'no-store', credentials: 'omit', signal: controller.signal });
    return { result: 'ok', status: response.status, ms: performance.now() - start };
  } catch {
    return { result: controller.signal.aborted ? 'timeout' : 'error', status: 0, ms: performance.now() - start };
  } finally {
    clearTimeout(timer);
  }
}

let running = null;
let lastCheck = null;

/**
 * Probes this site (static file, not served by the service worker) and the API health endpoint.
 * Site slow or down = internet problem; site fine but API not = server problem.
 */
export function checkConnection() {
  if (lastCheck && Date.now() - lastCheck.at < CHECK_REUSE_MS) return Promise.resolve(lastCheck.state);
  running ??= Promise.all([
    probe(`${import.meta.env.BASE_URL}robots.txt?probe=${Date.now()}`),
    probe(`${API_BASE_URL}/health?probe=${Date.now()}`),
  ])
    .then(([site, api]) => {
      const state = { site, api };
      lastCheck = { at: Date.now(), state };
      return state;
    })
    .finally(() => {
      running = null;
    });
  return running;
}

/** Returns offline | noInternet | slow | server | serverSlow, or null if nothing is wrong now. */
export function classifyConnection({ site, api }) {
  if (isOffline()) return 'offline';
  if (site.result === 'error' && api.result !== 'ok') return 'noInternet';
  if (site.result !== 'ok' || site.ms >= SLOW_PROBE_MS || isSlowConnection()) return 'slow';
  // The internet is fine from here on.
  if (api.result !== 'ok' || api.status >= 500) return 'server';
  if (api.ms >= SLOW_PROBE_MS) return 'serverSlow';
  return null;
}

/** A request that got no answer: timed out, dropped, or never left the device. */
export function isNoResponse(error) {
  if (!error || error.response || error.code === 'ERR_CANCELED') return false;
  return error.code === 'ECONNABORTED' || error.code === 'ETIMEDOUT' || error.code === 'ERR_NETWORK';
}

/** For a request with no answer, sets `error.networkIssue` (internet or server at fault). Never throws. */
export async function diagnoseNetworkError(error) {
  if (!isNoResponse(error) || error.networkIssue) return error;
  try {
    const timedOut = error.code === 'ECONNABORTED' || error.code === 'ETIMEDOUT';
    const issue = classifyConnection(await checkConnection());
    // Nothing wrong now: the server was slow on this request, or the link dropped for a moment.
    error.networkIssue = issue ?? (timedOut ? 'serverSlow' : 'unreachable');
  } catch {
    // Leave it to the plain rules in utils/errors.js.
  }
  return error;
}
