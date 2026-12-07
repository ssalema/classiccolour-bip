import { isOffline, isSlowConnection } from '../api/connection';

// Connection error texts: `message` for snackbars, `title`/`detail` for full screens, `lead` starts a sentence.
// Blame the internet or the server only when we are sure.
export const NETWORK_ISSUES = Object.freeze({
  offline: {
    title: "You're offline",
    message: "You're offline. Check your Wi-Fi or mobile data and try again.",
    detail: 'Check your Wi-Fi or mobile data. This page will retry by itself as soon as you are back online.',
    lead: "You're offline.",
  },
  // Connected to a network, but nothing on the internet answers (no data balance, captive Wi-Fi, dead signal).
  noInternet: {
    title: 'No internet connection',
    message: "Couldn't reach the server because your internet isn't working. Check your Wi-Fi or mobile data and try again.",
    detail: "Your device is connected to a network, but the internet isn't reachable. Check your Wi-Fi or mobile data, then try again.",
    lead: "Couldn't reach the server because your internet isn't working.",
  },
  slow: {
    title: 'Your internet connection is slow',
    message: "Couldn't reach the server in time because your internet connection is slow or unstable. Please try again.",
    detail: "Your internet connection is too slow or unstable to reach the server right now. Try again, or move to a spot with a better signal.",
    lead: "Couldn't reach the server in time because your internet connection is slow or unstable.",
  },
  // Checked: the internet is fine, the server is answering slowly.
  serverSlow: {
    title: 'The server is taking longer than usual',
    message: 'Your internet is working, but the server is taking longer than usual to respond. Please try again in a moment.',
    detail: 'Your internet connection is working, but the server is taking longer than usual to respond. It may still be starting up; try again in a moment.',
    lead: 'The server is taking longer than usual to respond.',
  },
  // Not checked (e.g. a page file): a timeout alone can't tell a slow link from a slow server, so blame neither.
  timeout: {
    title: 'This is taking longer than usual',
    message: "This is taking longer than usual, so it didn't go through. Check your internet connection and try again.",
    detail: "This is taking longer than usual. Check your internet connection; if it's working, the server may still be starting up. Try again in a moment.",
    lead: 'This is taking longer than usual.',
  },
  unreachable: {
    title: "Couldn't connect",
    message: "Couldn't connect. Check your internet connection. If it's working, the server may be briefly unavailable.",
    detail: "Check that your internet is working. If it is, the server may be briefly unavailable; try again in a moment.",
    lead: "Couldn't connect.",
  },
  server: {
    title: 'Server is not responding',
    message: "The server isn't responding right now. Your internet is working. Please try again in a moment.",
    detail: "Your internet connection is working, but the server isn't responding right now. Please try again in a moment.",
    lead: "The server isn't responding. Your internet is working.",
  },
});

/** A fetch/import that failed before any response: dropped connection, DNS, lazy chunk. */
const FETCH_FAILURE = /network error|failed to fetch|dynamically imported module|importing a module script failed|load failed|networkerror/i;

/** Returns the connection problem, or null when the server sent a real error to show as is. */
export function getNetworkIssue(error) {
  if (!error) return null;
  // Already checked against this site and the API (api/connection.js).
  if (error.networkIssue) return error.networkIssue;
  const status = error.response?.status;
  // A gateway/proxy answered for the API: the internet works, the app server does not.
  if (status === 502 || status === 503 || status === 504) return 'server';
  if (status) return null;

  const timedOut = error.code === 'ECONNABORTED' || error.code === 'ETIMEDOUT';
  if (!timedOut && error.code !== 'ERR_NETWORK' && !FETCH_FAILURE.test(error.message ?? '')) return null;
  if (isOffline()) return 'offline';
  if (isSlowConnection()) return 'slow';
  return timedOut ? 'timeout' : 'unreachable';
}

/** A request that changes data; sign-in and session calls are not saves. */
const isSave = (config) => Boolean(config) && !['get', 'head', undefined].includes(config.method?.toLowerCase()) && !config.url?.includes('/auth/');

/** Saves that carry an idempotency key are recorded once however often they are sent. */
const isSafeToRepeat = (config) => typeof config?.data === 'string' && /"requestId"\s*:/.test(config.data);

/** A save with no answer may still have gone through; say whether saving again is safe. */
function unconfirmedSaveMessage(issue, config) {
  const { lead } = NETWORK_ISSUES[issue];
  return isSafeToRepeat(config)
    ? `${lead} We couldn't confirm it was saved. Please try again; it won't be saved twice.`
    : `${lead} We couldn't confirm it was saved, so check before entering it again.`;
}

/** Extracts a user-friendly message from an Axios/API error. */
export function getErrorMessage(error, fallback = 'Something went wrong. Please try again.') {
  if (!error) return fallback;
  const issue = getNetworkIssue(error);
  if (issue) return isSave(error.config) ? unconfirmedSaveMessage(issue, error.config) : NETWORK_ISSUES[issue].message;
  return error.response?.data?.message || error.message || fallback;
}

// No form input for the upload field, so its errors show as a message instead.
const NON_FORM_FIELDS = new Set(['file']);

/** Pushes field-level API validation errors into react-hook-form. */
export function applyServerErrors(error, setError) {
  const errors = error?.response?.data?.errors;
  if (!Array.isArray(errors)) return false;
  let applied = false;
  for (const { field, message } of errors) {
    if (field && !NON_FORM_FIELDS.has(field)) {
      setError(field, { type: 'server', message });
      applied = true;
    }
  }
  return applied;
}
