import { z } from 'zod';
import { email, fullName as optionalName, password } from '../auth/auth.validation.js';
import { weaknessOf } from '../../utils/weakPassword.js';

/** Full name is shown everywhere as the user name, so it is required. */
const requiredName = optionalName.pipe(z.string().min(1, 'User name is required'));

export const createUserSchema = z
  .object({
    email,
    fullName: requiredName,
    password,
  })
  .superRefine((d, ctx) => {
    const reason = weaknessOf(d.password, { email: d.email, name: d.fullName });
    if (reason) ctx.addIssue({ code: 'custom', path: ['password'], message: reason });
  });

export const updateUserSchema = z.object({
  email,
  fullName: requiredName,
  isActive: z.boolean(),
});

/** `currentPassword` is the signed-in user's own password, so a stolen token alone can't change passwords. */
export const resetPasswordSchema = z
  .object({
    currentPassword: z.string().min(1, 'Enter your current password').max(72),
    password,
    confirmPassword: z.string().min(1, 'Please confirm the password'),
  })
  .refine((d) => d.password === d.confirmPassword, { path: ['confirmPassword'], message: 'Passwords do not match' });
