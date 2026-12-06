import { z } from 'zod';
import { email, fullName as optionalName, password } from '../auth/auth.validation.js';


/** The user name shown everywhere is the person's full name, so it is required. */
const requiredName = optionalName.pipe(z.string().min(1, 'User name is required'));

export const createUserSchema = z.object({
  email,
  fullName: requiredName,
  password,
});

export const updateUserSchema = z.object({
  email,
  fullName: requiredName,
  isActive: z.boolean(),
});

export const resetPasswordSchema = z
  .object({ password, confirmPassword: z.string().min(1, 'Please confirm the password') })
  .refine((d) => d.password === d.confirmPassword, { path: ['confirmPassword'], message: 'Passwords do not match' });
