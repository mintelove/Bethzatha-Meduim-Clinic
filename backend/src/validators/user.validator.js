import { z } from 'zod';
import { ALL_ROLES } from '../config/constants.js';

const objectIdRegex = /^[a-f\d]{24}$/i;

export const userIdParamSchema = z.object({
  id: z.string().regex(objectIdRegex, 'Invalid user ID format.'),
});

const usernameField = z
  .string({ required_error: 'Username is required.' })
  .trim()
  .min(2, 'Username must be at least 2 characters.')
  .max(60, 'Username must not exceed 60 characters.')
  .regex(
    /^[A-Za-z0-9][A-Za-z0-9 ._'-]*$/,
    'Username may contain letters, numbers, spaces, dots, hyphens, underscores, and apostrophes.'
  );

const passwordField = z
  .string({ required_error: 'Password is required.' })
  .min(8, 'Password must be at least 8 characters.')
  .max(128, 'Password must not exceed 128 characters.')
  .regex(/[A-Za-z]/, 'Password must include at least one letter.')
  .regex(/[0-9]/, 'Password must include at least one number.');

export const listUsersQuerySchema = z.object({
  q: z.string().trim().max(100).optional(),
  role: z.enum(['ALL', ...ALL_ROLES]).optional(),
  status: z.enum(['ALL', 'ACTIVE', 'INACTIVE']).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export const createUserSchema = z.object({
  username: usernameField,
  displayName: z
    .string({ required_error: 'Display name is required.' })
    .trim()
    .min(2, 'Display name must be at least 2 characters.')
    .max(100, 'Display name must not exceed 100 characters.'),
  role: z.enum(ALL_ROLES, { required_error: 'Role is required.' }),
  department: z.string().trim().max(80).optional().default(''),
  initialPassword: passwordField,
  isActive: z.boolean().optional().default(true),
});

export const updateUserSchema = z
  .object({
    username: usernameField.optional(),
    displayName: z
      .string()
      .trim()
      .min(2, 'Display name must be at least 2 characters.')
      .max(100, 'Display name must not exceed 100 characters.')
      .optional(),
    role: z.enum(ALL_ROLES).optional(),
    department: z.string().trim().max(80).optional(),
    isActive: z.boolean().optional(),
  })
  .refine(
    (data) =>
      data.username !== undefined ||
      data.displayName !== undefined ||
      data.role !== undefined ||
      data.department !== undefined ||
      data.isActive !== undefined,
    { message: 'At least one field must be provided for update.' }
  );

export const renameUsernameSchema = z.object({
  newUsername: usernameField,
});

export const updateUserStatusSchema = z.object({
  isActive: z.boolean({ required_error: 'isActive boolean is required.' }),
});

export const resetPasswordSchema = z
  .object({
    temporaryPassword: passwordField.optional(),
    generateTemporary: z.boolean().optional().default(false),
  })
  .refine(
    (data) => Boolean(data.temporaryPassword) || data.generateTemporary === true,
    { message: 'Provide a temporary password or set generateTemporary to true.' }
  );

export const listAuditLogsQuerySchema = z.object({
  action: z.string().trim().max(80).optional(),
  entityType: z.string().trim().max(60).optional(),
  status: z.enum(['ALL', 'SUCCESS', 'FAILURE']).optional(),
  actorId: z.string().regex(objectIdRegex).optional(),
  targetUserId: z.string().regex(objectIdRegex).optional(),
  preset: z.string().trim().max(40).optional(),
  datePreset: z.string().trim().max(40).optional(),
  date: z.string().trim().max(30).optional(),
  singleDate: z.string().trim().max(30).optional(),
  startDate: z.string().trim().max(30).optional(),
  endDate: z.string().trim().max(30).optional(),
  dateRanges: z.any().optional(),
  timezone: z.string().trim().max(80).optional(),
  q: z.string().trim().max(100).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(25),
});
