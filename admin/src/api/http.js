import axios from 'axios';
import { API_BASE_URL } from '../config/constants';
import { diagnoseNetworkError, recordTiming } from './connection';

// Access token lives only in memory (limits XSS exposure); refresh token is an httpOnly cookie.
let accessToken = null;
// Expiry on this device's clock, from the token's lifetime (exp - iat), so clock skew doesn't matter.
let accessExpiresAt = null;
let onSessionExpired = () => {};

function localExpiry(token) {
  try {
    const { iat, exp } = JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
    return Number.isFinite(iat) && Number.isFinite(exp) ? Date.now() + (exp - iat) * 1000 : null;
  } catch {
    return null;
  }
}

export const tokenStore = {
  get: () => accessToken,
  set: (token) => {
    accessToken = token;
    accessExpiresAt = token ? localExpiry(token) : null;
  },
  clear: () => {
    accessToken = null;
    accessExpiresAt = null;
  },
};

export const setSessionExpiredHandler = (handler) => {
  onSessionExpired = handler;
};

export const http = axios.create({
  baseURL: API_BASE_URL,
  withCredentials: true,
  timeout: 30_000,
  headers: { 'Content-Type': 'application/json' },
});

const AUTH_ENDPOINTS = ['/auth/login', '/auth/refresh', '/auth/logout'];
const isAuthEndpoint = (url) => AUTH_ENDPOINTS.some((p) => url?.includes(p));
// Endpoints that never need a session, so they never wait for one.
const isPublicEndpoint = (url) => isAuthEndpoint(url) || url?.includes('/settings/public');

/** Refresh this long before expiry, so requests don't hit a 401 first. */
const EXPIRY_MARGIN_MS = 30_000;

http.interceptors.request.use(async (config) => {
  // While the session is being restored, wait for the new token instead of risking a 401.
  if (!accessToken && refreshPromise && !isPublicEndpoint(config.url)) {
    await refreshPromise.catch(() => {});
  }
  // About to expire: renew first. If that fails, send as is and let a 401 take the path below.
  if (accessToken && accessExpiresAt && accessExpiresAt - Date.now() < EXPIRY_MARGIN_MS && !isPublicEndpoint(config.url)) {
    await refreshSession().catch(() => {});
  }
  if (accessToken) config.headers.Authorization = `Bearer ${accessToken}`;
  // Started after any session wait, so only the request itself is timed.
  config.sentAt = performance.now();
  return config;
});

/** Feeds the slow-connection check with how long this call spent on the internet. */
const timeResponse = (response) => {
  if (response?.config?.sentAt) recordTiming(performance.now() - response.config.sentAt, response.headers);
};

/** Only a 401 means the session is gone; timeouts, network errors and 5xx must not sign out. */
export const isSessionRejected = (error) => error?.response?.status === 401;

// One shared refresh for all requests that get 401 at the same time.
let refreshPromise = null;

// A server woken from sleep (cold start) can take well over 15s to answer its first request.
const REFRESH_TIMEOUT_MS = 15_000;
const RESTORE_TIMEOUT_MS = 45_000;

// Tabs share the refresh cookie, so refresh one tab at a time; otherwise a tab
// may resend a token another tab just rotated.
const oneTabAtATime = (run) => (navigator.locks?.request ? navigator.locks.request('cc.session-refresh', run) : run());

const postRefresh = (timeout) =>
  oneTabAtATime(() => axios.post(`${API_BASE_URL}/auth/refresh`, null, { withCredentials: true, timeout }));

/** Quick failure: a waking server's proxy (502-504) or a dropped connection. */
const isFastFailure = (error) => [502, 503, 504].includes(error?.response?.status) || error?.code === 'ERR_NETWORK';

/** Page-load / "Try again" restore: longer timeout, one retry if the server is waking. */
const restoreSession = () =>
  postRefresh(RESTORE_TIMEOUT_MS).catch((error) => {
    if (!isFastFailure(error)) throw error;
    return new Promise((resolve) => { setTimeout(resolve, 2000); }).then(() => postRefresh(RESTORE_TIMEOUT_MS));
  });

function refreshSession(restore = false) {
  if (!refreshPromise) {
    // Own timeout: this call gates the whole app on start, so it must fail rather than hang.
    refreshPromise = (restore ? restoreSession() : postRefresh(REFRESH_TIMEOUT_MS))
      .then(({ data }) => {
        tokenStore.set(data.data.accessToken);
        return data.data;
      })
      // No answer: find out whether the internet or the server is at fault, for the message shown.
      .catch((error) => diagnoseNetworkError(error).then(() => Promise.reject(error)))
      .finally(() => {
        refreshPromise = null;
      });
  }
  return refreshPromise;
}

// Page-load restore, started in main.jsx before React renders so it overlaps code loading.
let startupRefresh = null;

export function beginSessionRestore() {
  startupRefresh ??= refreshSession(true);
  // Avoids an "unhandled rejection" warning until someone takes it.
  startupRefresh.catch(() => {});
}

/** Returns the early restore on first call, then a new refresh on each retry. */
export function takeSessionRestore() {
  const early = startupRefresh;
  startupRefresh = null;
  return early ?? refreshSession(true);
}

http.interceptors.response.use(
  (response) => {
    timeResponse(response);
    return response;
  },
  async (error) => {
    timeResponse(error.response);
    const original = error.config;
    const status = error.response?.status;
    if (status === 401 && original && !original._retry && !isAuthEndpoint(original.url)) {
      original._retry = true;
      try {
        await refreshSession();
        return http(original);
      } catch (refreshError) {
        if (isSessionRejected(refreshError)) {
          tokenStore.clear();
          onSessionExpired();
        }
        // A failed refresh on a bad connection just fails this request; the session is kept.
        return Promise.reject(refreshError);
      }
    }
    // No answer: find out whether the internet or the server is at fault, for the message shown.
    await diagnoseNetworkError(error);
    return Promise.reject(error);
  },
);

/** Unwraps the standard `{ success, message, data, meta }` envelope. */
export const unwrap = (promise) => promise.then(({ data }) => data);
