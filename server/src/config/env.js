import 'dotenv/config';
import { z } from 'zod';

// Refuse to boot with the placeholder secrets from .env.example.
const secret = (name) =>
  z
    .string()
    .min(32, `${name} must be at least 32 characters`)
    .refine((v) => !/change-me/i.test(v), `${name} still uses the placeholder from .env.example`);

/** Express trust proxy: "false" | "true" | hop count | IP list. Must match the real proxy chain. */
const trustProxy = z
  .string()
  .trim()
  .optional()
  .transform((v) => {
    if (v === undefined || v === '') return undefined;
    if (v === 'true') return true;
    if (v === 'false') return false;
    if (/^\d+$/.test(v)) return Number(v);
    return v.split(',').map((s) => s.trim()).filter(Boolean);
  });

const DURATION_UNITS_MS = { s: 1000, m: 60 * 1000, h: 60 * 60 * 1000, d: 24 * 60 * 60 * 1000 };

/** Duration string such as "15m", "12h" or "7d" (a format jsonwebtoken also accepts). */
const duration = z
  .string()
  .trim()
  .regex(/^[1-9]\d*[smhd]$/, 'must be a duration like 15m, 12h or 7d');

const durationToMs = (v) => Number(v.slice(0, -1)) * DURATION_UNITS_MS[v.slice(-1)];

const envSchema = z
  .object({
    // Fail closed: a host that forgets NODE_ENV gets production behaviour, not debug output.
    NODE_ENV: z.enum(['development', 'production', 'test']).default('production'),
    PORT: z.coerce.number().int().positive().default(5000),
    CLIENT_URL: z.string().default('http://localhost:5173'),
    APP_TIMEZONE: z.string().default('Asia/Kolkata'),
    TRUST_PROXY: trustProxy,
    FORCE_HTTPS: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),

    MONGODB_URI: z.string().min(1, 'MONGODB_URI is required'),

    JWT_ACCESS_SECRET: secret('JWT_ACCESS_SECRET'),
    JWT_REFRESH_SECRET: secret('JWT_REFRESH_SECRET'),
    JWT_ACCESS_EXPIRES_IN: duration.default('15m'),
    JWT_REFRESH_EXPIRES_IN: duration.default('7d'),
    // Absolute cap on a login session: refreshing never keeps it alive past this.
    SESSION_MAX_AGE: duration.default('30d'),
    BCRYPT_SALT_ROUNDS: z.coerce.number().int().min(10).max(15).default(12),
    // Unset: "none" in production (panel and API are usually cross-site), "strict" elsewhere.
    COOKIE_SAMESITE: z.enum(['lax', 'strict', 'none']).optional(),

    CLOUDINARY_CLOUD_NAME: z.string().optional().default(''),
    CLOUDINARY_API_KEY: z.string().optional().default(''),
    CLOUDINARY_API_SECRET: z.string().optional().default(''),
    CLOUDINARY_FOLDER: z.string().default('classic-colour'),
  })
  .refine((e) => e.JWT_ACCESS_SECRET !== e.JWT_REFRESH_SECRET, {
    path: ['JWT_REFRESH_SECRET'],
    message: 'JWT_REFRESH_SECRET must differ from JWT_ACCESS_SECRET',
  })
  .refine((e) => durationToMs(e.SESSION_MAX_AGE) >= durationToMs(e.JWT_REFRESH_EXPIRES_IN), {
    path: ['SESSION_MAX_AGE'],
    message: 'SESSION_MAX_AGE must be at least JWT_REFRESH_EXPIRES_IN',
  });

// ADMIN_URL is accepted as an alias of CLIENT_URL.
const parsed = envSchema.safeParse({
  ...process.env,
  CLIENT_URL: process.env.CLIENT_URL || process.env.ADMIN_URL || undefined,
});

if (!parsed.success) {
  // Logger depends on env, so fall back to console for boot-time failures.
  console.error('Invalid environment configuration:');
  for (const issue of parsed.error.issues) {
    console.error(`  - ${issue.path.join('.')}: ${issue.message}`);
  }
  process.exit(1);
}

const raw = parsed.data;

export const env = Object.freeze({
  ...raw,
  isProduction: raw.NODE_ENV === 'production',
  isDevelopment: raw.NODE_ENV === 'development',
  refreshTokenMs: durationToMs(raw.JWT_REFRESH_EXPIRES_IN),
  sessionMaxAgeMs: durationToMs(raw.SESSION_MAX_AGE),
  cookieSameSite: raw.COOKIE_SAMESITE ?? (raw.NODE_ENV === 'production' ? 'none' : 'strict'),
  // Default: one proxy in production, none elsewhere.
  trustProxy: raw.TRUST_PROXY ?? (raw.NODE_ENV === 'production' ? 1 : false),
  // Browsers send Origin lowercase with no trailing slash, so normalise to match.
  clientOrigins: raw.CLIENT_URL.split(',').map((o) => o.trim().replace(/\/+$/, '').toLowerCase()).filter(Boolean),
  cloudinaryEnabled: Boolean(
    raw.CLOUDINARY_CLOUD_NAME && raw.CLOUDINARY_API_KEY && raw.CLOUDINARY_API_SECRET,
  ),
});
