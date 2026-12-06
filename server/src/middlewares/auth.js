import { User } from '../models/User.js';
import { RefreshToken } from '../models/RefreshToken.js';
import { ApiError } from '../utils/ApiError.js';
import { verifyAccessToken } from '../utils/tokens.js';
import { hasPermission } from '../constants/permissions.js';

/** Short-lived user + session cache. Other instances only see a revocation after the TTL. */
const AUTH_CACHE_TTL_MS = 60 * 1000;
const AUTH_CACHE_MAX_ENTRIES = 1000;
const authCache = new Map();
// Bumped on every invalidation, so a lookup that started before it is never cached.
let generation = 0;

async function cachedLookup(key, load) {
  const hit = authCache.get(key);
  if (hit && hit.expiresAt > Date.now()) return hit.value;

  const startedIn = generation;
  const value = await load();
  // A sign-out, role or password change landed while this loaded: the value may predate it.
  if (startedIn !== generation) return value;
  if (authCache.size >= AUTH_CACHE_MAX_ENTRIES) authCache.clear();
  if (value) authCache.set(key, { value, expiresAt: Date.now() + AUTH_CACHE_TTL_MS });
  else authCache.delete(key);
  return value;
}

/** Call after revoking sessions or changing a user's username, status or password. */
export function invalidateAuthCache() {
  generation += 1;
  authCache.clear();
}

const loadAuthUser = (id) =>
  cachedLookup(`user:${id}`, () => User.findById(id).select('username fullName isActive passwordChangedAt').lean());

/** An access token is only valid while its session (refresh-token family) has an unrevoked token. */
const isSessionActive = (sessionId) =>
  cachedLookup(`session:${sessionId}`, async () =>
    Boolean(await RefreshToken.exists({ family: sessionId, revokedAt: null, expiresAt: { $gt: new Date() } })),
  );

/** Last time lastSeenAt was written per user, so activity costs at most one write a minute. */
const LAST_SEEN_INTERVAL_MS = 60 * 1000;
const lastSeenWrites = new Map();

function touchLastSeen(userId) {
  const nowMs = Date.now();
  if (nowMs - (lastSeenWrites.get(userId) ?? 0) < LAST_SEEN_INTERVAL_MS) return;
  if (lastSeenWrites.size >= AUTH_CACHE_MAX_ENTRIES) lastSeenWrites.clear();
  lastSeenWrites.set(userId, nowMs);
  // Best effort: a failed write must never fail the request.
  User.updateOne({ _id: userId }, { $set: { lastSeenAt: new Date(nowMs) } }).catch(() => {});
}

/** Requires a valid Bearer token from an active user. Tokens issued before the last password change are rejected. */
export async function authenticate(req, _res, next) {
  try {
    const header = req.get('authorization') ?? '';
    const [scheme, token] = header.split(' ');
    if (scheme !== 'Bearer' || !token) throw ApiError.unauthorized();

    const payload = verifyAccessToken(token);
    if (!payload.sid) throw ApiError.unauthorized('Session is no longer valid. Please sign in again');

    const [user, sessionActive] = await Promise.all([loadAuthUser(payload.sub), isSessionActive(payload.sid)]);
    if (!user) throw ApiError.unauthorized('Account no longer exists');
    if (!user.isActive) throw ApiError.unauthorized('This account has been deactivated. Contact the owner.');
    if (!sessionActive) throw ApiError.unauthorized('Session is no longer valid. Please sign in again');

    if (user.passwordChangedAt && payload.iat * 1000 < user.passwordChangedAt.getTime() - 1000) {
      throw ApiError.unauthorized('Password was changed. Please sign in again');
    }

    req.user = {
      id: String(user._id),
      username: user.username,
      name: user.fullName || user.username,
      sessionId: payload.sid,
    };
    touchLastSeen(req.user.id);
    next();
  } catch (err) {
    next(err);
  }
}

/** Allows the request when the user has at least one of `permissions` (every user has all of them). */
export const requirePermission = (...permissions) => (req, _res, next) => {
  if (!req.user) return next(ApiError.unauthorized());
  if (permissions.length && !permissions.some((p) => hasPermission(p))) {
    return next(ApiError.forbidden('You do not have access to this action.'));
  }
  return next();
};

/** Route-level guard by HTTP method: reads need `view`, writes need `manage`. */
export const permitByMethod = ({ view, manage }) => (req, res, next) => {
  const isRead = req.method === 'GET' || req.method === 'HEAD';
  return requirePermission(...(isRead ? [view, manage].flat().filter(Boolean) : [manage].flat()))(req, res, next);
};
