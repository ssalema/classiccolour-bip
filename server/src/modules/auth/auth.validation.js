import { z } from 'zod';

/** Shared with the admin CLI (scripts/admin.js), so every way of setting a password has the same rules. */
export const password = z
  .string()
  .min(8, 'Password must be at least 8 characters')
  .max(72, 'Password must be at most 72 characters')
  .regex(/[A-Za-z]/, 'Password must contain a letter')
  .regex(/\d/, 'Password must contain a number');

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

export const updateProfileSchema = z.object({
  email,
  fullName: fullName.pipe(z.string().min(1, 'User name is required')).optional(),
});

export const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(1, 'Current password is required').max(72),
    newPassword: password,
    confirmPassword: z.string().min(1, 'Please confirm the new password'),
  })
  .refine((d) => d.newPassword === d.confirmPassword, {
    path: ['confirmPassword'],
    message: 'Passwords do not match',
  })
  .refine((d) => d.newPassword !== d.currentPassword, {
    path: ['newPassword'],
    message: 'New password must be different from the current password',
  });
