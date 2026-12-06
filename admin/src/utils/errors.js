// Connection error texts: `message` for snackbars, `title`/`detail` for full screens,
// `lead` starts a longer sentence. Blames the server only when sure.
export const NETWORK_ISSUES = Object.freeze({
  offline: {
    title: "You're offline",
    message: "You're offline. Check your Wi-Fi or mobile data and try again.",
    detail: 'Check your Wi-Fi or mobile data. This page will retry by itself as soon as you are back online.',
    lead: "You're offline.",
  },
  slow: {
    title: 'Your connection is slow',
    message: "Your internet connection is slow or unstable, so this didn't go through. Please try again.",
    detail: 'This is taking too long, most likely because the internet connection is slow or unstable. Try again, or move to a better signal.',
    lead: 'Your internet connection is slow or unstable.',
  },
  // A timeout alone can't tell a slow link from a slow (e.g. just woken) server, so blame neither.
  timeout: {
    title: 'This is taking longer than usual',
    message: "The server is taking longer than usual to respond, so this didn't go through. Please try again.",
    detail: 'The server is taking longer than usual to respond. It may still be starting up; try again in a moment.',
    lead: 'The server is taking longer than usual to respond.',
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
    lead: "The server isn't responding.",
  },
});

const isOffline = () => typeof navigator !== 'undefined' && navigator.onLine === false;

/** Network Information API (Chromium/Android): the browser's own estimate of a weak link. */
const isWeakConnection = () => ['slow-2g', '2g'].includes(globalThis.navigator?.connection?.effectiveType);

/** A fetch/import that failed before any response: dropped connection, DNS, lazy chunk. */
const FETCH_FAILURE = /network error|failed to fetch|dynamically imported module|importing a module script failed|load failed|networkerror/i;

/** Returns the connection problem, or null when the server sent a real error to show as is. */
export function getNetworkIssue(error) {
  if (!error) return null;
  const status = error.response?.status;
  // A gateway/proxy answered for the API: the internet works, the app server does not.
  if (status === 502 || status === 503 || status === 504) return 'server';
  if (status) return null;

  const timedOut = error.code === 'ECONNABORTED' || error.code === 'ETIMEDOUT';
  if (!timedOut && error.code !== 'ERR_NETWORK' && !FETCH_FAILURE.test(error.message ?? '')) return null;
  if (isOffline()) return 'offline';
  if (isWeakConnection()) return 'slow';
  return timedOut ? 'timeout' : 'unreachable';
}

/** Extracts a user-friendly message from an Axios/API error. */
export function getErrorMessage(error, fallback = 'Something went wrong. Please try again.') {
  if (!error) return fallback;
  const issue = getNetworkIssue(error);
  if (issue) return NETWORK_ISSUES[issue].message;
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
