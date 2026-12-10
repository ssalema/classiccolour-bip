import { z } from 'zod';
import { weaknessOf } from '../../utils/weakPassword.js';

/**
 * Shared with the admin CLI (scripts/admin.js), so every way of setting a password has the same rules.
 * The last check refuses common, repeated and sequential passwords. The "contains your name or
 * email" check needs the account, so the places that know it run `weaknessOf` again with it.
 */
export const password = z
  .string()
  .min(8, 'Password must be at least 8 characters')
  .max(72, 'Password must be at most 72 characters')
  .regex(/[a-z]/, 'Password must contain a lowercase letter')
  .regex(/[A-Z]/, 'Password must contain an uppercase letter')
  .regex(/\d/, 'Password must contain a number')
  .superRefine((v, ctx) => {
    const reason = weaknessOf(v);
    if (reason) ctx.addIssue({ code: 'custom', message: reason });
  });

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
