import { z } from 'zod';

const objectId = z.string().regex(/^[0-9a-fA-F]{24}$/, 'Invalid MongoDB ID');

export const idParamSchema = z.object({ id: objectId });

export const createAppointmentSchema = z.object({
  patientId: objectId,
  doctorId: objectId,
  appointmentDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must be YYYY-MM-DD'),
  appointmentTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Time must be HH:mm (00:00–23:59)').optional().default('09:00'),
  reason: z.string().trim().min(2).max(400),
  notes: z.string().trim().max(500).optional(),
  sendConfirmationSms: z.boolean().optional().default(false),
});

export const updateAppointmentSchema = z.object({
  appointmentDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  appointmentTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Time must be HH:mm (00:00–23:59)').optional(),
  doctorId: objectId.optional(),
  reason: z.string().trim().min(2).max(400).optional(),
  status: z
    .enum(['SCHEDULED', 'CONFIRMED', 'CHECKED_IN', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED', 'RESCHEDULED', 'NO_SHOW'])
    .optional(),
  notes: z.string().trim().max(500).optional(),
  cancellationReason: z.string().trim().max(300).optional(),
});

export const listAppointmentsQuerySchema = z.object({
  q: z.string().trim().max(100).optional(),
  date: z.string().trim().max(30).optional(),
  singleDate: z.string().trim().max(30).optional(),
  datePreset: z.string().trim().max(40).optional(),
  preset: z
    .enum([
      'ALL',
      'TODAY',
      'YESTERDAY',
      'TOMORROW',
      'THIS_WEEK',
      'LAST_WEEK',
      'NEXT_WEEK',
      'THIS_MONTH',
      'LAST_MONTH',
      'SINGLE_DATE',
      'CUSTOM_DATE',
      'CUSTOM_RANGE',
      'MULTIPLE_RANGES',
    ])
    .optional()
    .default('ALL'),
  startDate: z.string().trim().max(30).optional(),
  endDate: z.string().trim().max(30).optional(),
  dateRanges: z.any().optional(),
  timezone: z.string().trim().max(80).optional(),
  doctorId: objectId.optional(),
  patientId: objectId.optional(),
  status: z.string().trim().max(30).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(25),
});

export const checkInAppointmentSchema = z.object({
  doctorId: objectId.optional().nullable(),
  priority: z.enum(['NORMAL', 'URGENT', 'EMERGENCY']).optional().default('NORMAL'),
  chiefComplaint: z.string().trim().max(300).optional().default(''),
  linkExistingVisit: z.boolean().optional().default(false),
});

export const startAppointmentConsultationSchema = z.object({
  mode: z.enum(['consultation', 'investigations', 'vitals']).optional().default('consultation'),
  priority: z.enum(['NORMAL', 'URGENT', 'EMERGENCY']).optional().default('NORMAL'),
  chiefComplaint: z.string().trim().max(300).optional().default(''),
});
