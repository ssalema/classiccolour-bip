import { z } from 'zod';

/** Fragments that top every leaked-password list (and the business name): a password containing one is guessable. */
const WEAK_FRAGMENTS = [
  'password', 'passw0rd', 'qwerty', 'asdfgh', 'zxcvbn', '123456', '654321', 'abcdef', 'abc123',
  'admin', 'welcome', 'letmein', 'iloveyou', 'monkey', 'dragon', 'india', 'classic', 'colour', 'color',
];
const MIN_UNIQUE_CHARS = 5;

/** Shared with the admin CLI (scripts/admin.js), so every way of setting a password has the same rules. */
export const password = z
  .string()
  .min(10, 'Password must be at least 10 characters')
  .max(72, 'Password must be at most 72 characters')
  .regex(/[A-Za-z]/, 'Password must contain a letter')
  .regex(/\d/, 'Password must contain a number')
  .refine((v) => new Set(v.toLowerCase()).size >= MIN_UNIQUE_CHARS, 'Password repeats too few characters')
  .refine(
    (v) => !WEAK_FRAGMENTS.some((w) => v.toLowerCase().includes(w)),
    'Password is too common or easy to guess. Avoid words like "password", "admin" or the shop name',
  );

export const username = z
  .string()
  .trim()
  .toLowerCase()
  .min(3, 'Username must be at least 3 characters')
  .max(50, 'Username must be at most 50 characters')
  .regex(/^[a-z0-9._-]+$/, 'Only letters, numbers, dot, underscore and hyphen are allowed');

export const email = z
  .string()
  .trim()
  .toLowerCase()
  .min(1, 'Email is required')
  .max(254, 'Email is too long')
  .pipe(z.email('Enter a valid email address'));

/** Email is the login ID. Older accounts without an email can still sign in with their username. */
export const loginSchema = z.object({
  email: z.string().trim().toLowerCase().min(1, 'Email is required').max(254).regex(/^\S+$/, 'Email cannot contain spaces'),
  password: z.string().min(1, 'Password is required').max(72),
});

export const fullName = z.preprocess((v) => v ?? '', z.string().trim().max(80, 'Name is too long'));
