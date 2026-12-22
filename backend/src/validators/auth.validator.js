import { z } from 'zod';
import { LANGUAGES, THEMES } from '../config/constants.js';

export const loginSchema = z.object({
  username: z
    .string({ required_error: 'Username is required.' })
    .trim()
    .min(1, 'Username is required.')
    .max(60, 'Username must not exceed 60 characters.'),
  password: z
    .string({ required_error: 'Password is required.' })
    .min(1, 'Password is required.')
    .max(128, 'Password is too long.'),
});

export const changePasswordSchema = z.object({
  currentPassword: z
    .string({ required_error: 'Current password is required.' })
    .min(1, 'Current password is required.'),
  newPassword: z
    .string({ required_error: 'New password is required.' })
    .min(8, 'New password must be at least 8 characters.')
    .max(128, 'New password is too long.')
    .regex(/[A-Za-z]/, 'New password must include at least one letter.')
    .regex(/[0-9]/, 'New password must include at least one number.'),
});

export const changeUsernameSchema = z.object({
  currentPassword: z
    .string({ required_error: 'Current password is required.' })
    .min(1, 'Current password is required.'),
  newUsername: z
    .string({ required_error: 'New username is required.' })
    .trim()
    .min(2, 'Username must be at least 2 characters.')
    .max(60, 'Username must not exceed 60 characters.')
    .regex(/^[A-Za-z0-9._\- ]+$/, 'Username may contain only letters, numbers, spaces, dots, hyphens, and underscores.'),
});

export const updatePreferencesSchema = z
  .object({
    preferredLanguage: z.enum(LANGUAGES).optional(),
    preferredTheme: z.enum(THEMES).optional(),
  })
  .refine(
    (data) =>
      data.preferredLanguage !== undefined || data.preferredTheme !== undefined,
    { message: 'At least one preference field is required.' }
  );
