import { FilterXSS } from 'xss';

/** Strips HTML tags from body strings (defense in depth for print/PDF). Plain "<" or "&" are kept. */
const filter = new FilterXSS({
  whiteList: {},
  stripIgnoreTag: true,
  stripIgnoreTagBody: ['script', 'style', 'iframe', 'object'],
  escapeHtml: (html) => html,
});

export const stripTags = (value) => filter.process(value);

// Secrets are hashed, never rendered: filtering them would silently change the password.
const SECRET_KEYS = new Set(['password', 'currentPassword', 'newPassword', 'confirmPassword']);

function clean(value) {
  if (typeof value === 'string') return filter.process(value);
  if (Array.isArray(value)) return value.map(clean);
  if (value && typeof value === 'object') {
    for (const key of Object.keys(value)) {
      if (!SECRET_KEYS.has(key)) value[key] = clean(value[key]);
    }
    return value;
  }
  return value;
}

export function xssSanitizer(req, _res, next) {
  if (req.body && typeof req.body === 'object') req.body = clean(req.body);
  next();
}
