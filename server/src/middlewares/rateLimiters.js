import crypto from 'node:crypto';
import { ipKeyGenerator, rateLimit } from 'express-rate-limit';
import { isTrustedDevice } from '../utils/deviceTrust.js';
import { MongoRateLimitStore } from './rateLimitStore.js';

const baseOptions = {
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  handler: (_req, res, _next, options) =>
    res.status(options.statusCode).json({ success: false, message: options.message, errors: [] }),
};

/** Shared MongoDB counters, so every instance enforces the same limits. */
const limiter = (name, options) => rateLimit({ ...baseOptions, ...options, store: new MongoRateLimitStore(`rl:${name}`) });

/** Flood guard on every request. In memory, since a MongoDB store would add a write per request. */
export const apiLimiter = rateLimit({
  ...baseOptions,
  windowMs: 15 * 60 * 1000,
  limit: 1000,
  message: 'Too many requests, please slow down.',
});

export const loginLimiter = limiter('login', {
  windowMs: 15 * 60 * 1000,
  limit: 10,
  skipSuccessfulRequests: true,
  message: 'Too many login attempts. Please try again in 15 minutes.',
});

/**
 * Per-account login throttle that holds even when IPs rotate. Keyed by a login-ID (email) hash.
 * Trusted browsers skip it, so an attacker cannot lock the owner out.
 */
const accountKey = (loginId) =>
  `account:${crypto.createHash('sha256').update(String(loginId ?? '').trim().toLowerCase()).digest('hex')}`;

export const accountLoginLimiter = limiter('account', {
  windowMs: 60 * 60 * 1000,
  limit: 30,
  skipSuccessfulRequests: true,
  skip: (req) => isTrustedDevice(req, req.body?.email),
  keyGenerator: (req) => accountKey(req.body?.email),
  message: 'Too many failed sign-in attempts for this account. Please try again later.',
});

/** Lifts the per-account login block, e.g. after `npm run admin:reset-password`. */
export const clearAccountLoginLimit = (loginId) => accountLoginLimiter.resetKey(accountKey(loginId));

export const sensitiveLimiter = limiter('sensitive', {
  windowMs: 15 * 60 * 1000,
  limit: 20,
  message: 'Too many attempts. Please try again later.',
});

/** Cookie-based session endpoints (refresh / logout). */
export const sessionLimiter = limiter('session', {
  windowMs: 15 * 60 * 1000,
  limit: 100,
  message: 'Too many requests, please slow down.',
});

/** Image uploads are proxied to Cloudinary, so cap them per signed-in user to protect the quota. */
export const uploadLimiter = limiter('upload', {
  windowMs: 15 * 60 * 1000,
  limit: 20,
  keyGenerator: (req) => `upload:${req.user.id}`,
  message: 'Too many uploads. Please try again later.',
});

/** Money and stock writes per signed-in user: generous for a busy counter, a wall for a runaway script. */
export const writeLimiter = limiter('write', {
  windowMs: 15 * 60 * 1000,
  limit: 600,
  skip: (req) => req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS',
  keyGenerator: (req) => `write:${req.user?.id ?? ipKeyGenerator(req.ip)}`,
  message: 'Too many changes in a short time. Please wait a few minutes and try again.',
});
