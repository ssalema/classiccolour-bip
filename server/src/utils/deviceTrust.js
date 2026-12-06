import crypto from 'node:crypto';
import { env } from '../config/env.js';
import { DEVICE_COOKIE_NAME, DEVICE_TRUST_MS, REFRESH_COOKIE_PATH } from '../constants/index.js';
import { refreshCookieOptions } from './tokens.js';

/** "Known device" cookie: lets a browser that signed in before skip the per-account login throttle. */

// Own key, derived so a device cookie can never be confused with a JWT.
const KEY = crypto.createHmac('sha256', env.JWT_REFRESH_SECRET).update('login-device-trust-v1').digest();

const normalize = (username) => String(username ?? '').trim().toLowerCase();

const sign = (username, issuedAt) =>
  crypto.createHmac('sha256', KEY).update(`${normalize(username)}.${issuedAt}`).digest('base64url');

export function setDeviceCookie(res, username) {
  const issuedAt = Date.now().toString(36);
  res.cookie(DEVICE_COOKIE_NAME, `${issuedAt}.${sign(username, issuedAt)}`, {
    ...refreshCookieOptions(),
    path: REFRESH_COOKIE_PATH,
    maxAge: DEVICE_TRUST_MS,
  });
}

/** True when the request carries a valid, unexpired device cookie for `username`. */
export function isTrustedDevice(req, username) {
  const value = req.cookies?.[DEVICE_COOKIE_NAME];
  if (typeof value !== 'string' || !normalize(username)) return false;

  const [issuedAt, mac] = value.split('.');
  const issuedMs = parseInt(issuedAt, 36);
  if (!mac || !Number.isFinite(issuedMs) || Date.now() - issuedMs > DEVICE_TRUST_MS) return false;

  const expected = Buffer.from(sign(username, issuedAt));
  const given = Buffer.from(mac);
  return expected.length === given.length && crypto.timingSafeEqual(expected, given);
}
