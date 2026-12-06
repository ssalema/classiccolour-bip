import { env } from '../config/env.js';

/** With FORCE_HTTPS, plain-HTTP requests (as reported by the proxy) are redirected to HTTPS. */
export function httpsRedirect(req, res, next) {
  if (!env.FORCE_HTTPS || req.secure) return next();
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    return res.status(403).json({ success: false, message: 'HTTPS is required', errors: [] });
  }
  return res.redirect(308, `https://${req.get('host')}${req.originalUrl}`);
}
