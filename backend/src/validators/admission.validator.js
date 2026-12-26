import { z } from 'zod';
import { ADMISSION_STATUSES, BED_STATUSES } from '../config/constants.js';

const objectIdRegex = /^[a-f\d]{24}$/i;

export const idParamSchema = z.object({
  id: z.string().regex(objectIdRegex, 'Invalid ID format.'),
});

export const visitIdParamSchema = z.object({
  visitId: z.string().regex(objectIdRegex, 'Invalid visit ID format.'),
});

export const bedIdParamSchema = z.object({
  bedId: z.string().regex(objectIdRegex, 'Invalid bed ID format.'),
});

export const roomIdParamSchema = z.object({
  roomId: z.string().regex(objectIdRegex, 'Invalid room ID format.'),
});

const ROOM_WARD_TYPES = [
  'OBSERVATION',
  'GENERAL',
  'PRIVATE',
  'SEMI_PRIVATE',
  'EMERGENCY',
  'MATERNITY',
  'PEDIATRIC',
  'ISOLATION',
];

const nullablePriceSchema = z.preprocess(
  (v) => (v === '' || v === null || v === undefined ? null : Number(v)),
  z.number().min(0, 'Price must be 0 or greater.').max(1000000).nullable()
);

export const listRoomsQuerySchema = z.object({
  includeInactive: z
    .union([z.boolean(), z.enum(['true', 'false'])])
    .optional()
    .transform((v) => v === true || v === 'true'),
});

export const updateAdmissionPricingSchema = z.object({
  dailyBedPrice: z.coerce.number().min(0, 'Daily bed price must be 0 or greater.').max(1000000),
  lateGraceMinutes: z.coerce.number().int().min(0).max(720).optional(),
});

export const createRoomSchema = z.object({
  roomNumber: z.string().trim().min(1, 'Room number is required.').max(30),
  name: z.string().trim().min(2, 'Room name is required.').max(120),
  wardType: z.enum(ROOM_WARD_TYPES).optional().default('GENERAL'),
  floor: z.string().trim().max(40).optional().default('Ground Floor'),
  dailyPrice: nullablePriceSchema.optional().default(null),
  roomStatus: z
    .enum(['AVAILABLE', 'MAINTENANCE', 'INACTIVE'])
    .optional()
    .default('AVAILABLE'),
  description: z.string().trim().max(300).optional().default(''),
  initialBedsCount: z.coerce.number().int().min(0).max(30).optional().default(0),
});

export const updateRoomSchema = z
  .object({
    roomNumber: z.string().trim().min(1).max(30).optional(),
    name: z.string().trim().min(2).max(120).optional(),
    wardType: z.enum(ROOM_WARD_TYPES).optional(),
    floor: z.string().trim().max(40).optional(),
    dailyPrice: nullablePriceSchema.optional(),
    roomStatus: z.enum(['AVAILABLE', 'MAINTENANCE', 'INACTIVE']).optional(),
    isActive: z.boolean().optional(),
    description: z.string().trim().max(300).optional(),
    addBedsCount: z.coerce.number().int().min(0).max(30).optional(),
  })
  .refine((d) => Object.keys(d).length > 0, {
    message: 'Provide at least one room field to update.',
  });

export const createBedSchema = z.object({
  roomId: z.string().regex(objectIdRegex, 'Valid roomId is required.'),
  bedNumber: z.string().trim().min(1, 'Bed number is required.').max(30),
  dailyPrice: nullablePriceSchema.optional().default(null),
  status: z
    .enum([BED_STATUSES.AVAILABLE, BED_STATUSES.RESERVED, BED_STATUSES.MAINTENANCE])
    .optional()
    .default(BED_STATUSES.AVAILABLE),
  notes: z.string().trim().max(300).optional().default(''),
});

export const updateBedSchema = z
  .object({
    bedNumber: z.string().trim().min(1).max(30).optional(),
    dailyPrice: nullablePriceSchema.optional(),
    status: z
      .enum([BED_STATUSES.AVAILABLE, BED_STATUSES.RESERVED, BED_STATUSES.MAINTENANCE])
      .optional(),
    isActive: z.boolean().optional(),
    notes: z.string().trim().max(300).optional(),
  })
  .refine((d) => Object.keys(d).length > 0, {
    message: 'Provide at least one bed field to update.',
  });

export const updateBedStatusSchema = z.object({
  status: z.enum([
    BED_STATUSES.AVAILABLE,
    BED_STATUSES.RESERVED,
    BED_STATUSES.MAINTENANCE,
  ]),
  notes: z.string().trim().max(300).optional(),
});

export const createAdmissionSchema = z.object({
  patientId: z.string().regex(objectIdRegex, 'Valid patientId is required.').optional(),
  visitId: z.string().regex(objectIdRegex, 'Valid visitId is required.'),
  consultationId: z.string().regex(objectIdRegex).optional().nullable(),
  roomId: z.string().regex(objectIdRegex, 'Valid roomId is required.').optional(),
  bedId: z.string().regex(objectIdRegex, 'Valid bedId is required.'),
  durationPreset: z
    .enum(['1_DAY', '2_DAYS', '3_DAYS', '4_DAYS', '5_DAYS', 'CUSTOM'])
    .optional()
    .default('1_DAY'),
  durationDays: z.coerce.number().int().min(1).max(180).optional(),
  admittedAt: z.string().trim().optional(),
  expectedDischargeAt: z.string().trim().optional(),
  reasonForAdmission: z
    .string()
    .trim()
    .min(3, 'Reason for admission is required.')
    .max(600),
  admissionNotes: z.string().trim().max(1200).optional().default(''),
});

export const extendAdmissionSchema = z
  .object({
    additionalDays: z.coerce.number().int().min(1).max(180).optional(),
    newExpectedDischargeAt: z.string().trim().optional(),
    reason: z.string().trim().max(400).optional().default('Clinical stay extension'),
  })
  .refine(
    (d) => Boolean(d.additionalDays) || Boolean(d.newExpectedDischargeAt),
    {
      message: 'Provide either additionalDays or a newExpectedDischargeAt date/time.',
    }
  );

export const sendAdmissionForPaymentSchema = z.object({
  actualDischargeAt: z.string().trim().optional(),
  notes: z.string().trim().max(600).optional().default(''),
});

export const confirmDischargeSchema = z.object({
  actualDischargeAt: z.string().trim().optional(),
  dischargeNotes: z.string().trim().max(1200).optional().default(''),
  adminOverride: z.boolean().optional().default(false),
  overrideReason: z.string().trim().max(400).optional().default(''),
});

export const adjustAdmissionRateSchema = z.object({
  dailyRate: z.coerce.number().min(0).max(1000000),
  reason: z.string().trim().min(5, 'Correction reason is required (min 5 characters).').max(400),
});

export const listAdmissionsQuerySchema = z.object({
  q: z.string().trim().max(100).optional(),
  status: z
    .enum(['ALL', 'ACTIVE', 'PENDING_PAYMENTS', 'OVERDUE', ...Object.values(ADMISSION_STATUSES)])
    .optional()
    .default('ALL'),
  paymentStatus: z
    .enum(['ALL', 'PENDING', 'PARTIALLY_PAID', 'PAID'])
    .optional()
    .default('ALL'),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  format: z.enum(['json', 'pdf']).optional().default('json'),
  orientation: z.enum(['portrait', 'landscape']).optional(),
});
