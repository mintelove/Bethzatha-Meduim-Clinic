import { z } from 'zod';
import {
  ALL_VISIT_STATUSES,
  DEPARTMENTS,
  SEX_VALUES,
  VISIT_PRIORITIES,
  VISIT_TYPES,
} from '../config/constants.js';

const objectIdRegex = /^[a-f\d]{24}$/i;

export const idParamSchema = z.object({
  id: z.string().regex(objectIdRegex, 'Invalid record ID format.'),
});

const normalizeNamePreprocess = (raw) => {
  if (!raw || typeof raw !== 'object') return raw;
  const obj = { ...raw };
  if (!obj.fullName && (obj.firstName || obj.lastName)) {
    obj.fullName = [obj.firstName, obj.middleName, obj.lastName]
      .map((p) => (p ? String(p).trim() : ''))
      .filter(Boolean)
      .join(' ');
  }
  return obj;
};

export const registerPatientSchema = z.preprocess(
  normalizeNamePreprocess,
  z.object({
    fullName: z.string().trim().min(2, 'Full name is required.').max(160),
    sex: z.enum(SEX_VALUES, { required_error: 'Sex is required.' }),
    ageYears: z.coerce
      .number({ required_error: 'Age (years) is required.' })
      .min(0)
      .max(130),
    phone: z
      .string()
      .trim()
      .min(7, 'Valid phone number is required.')
      .max(30),
    address: z.string().trim().min(2, 'Address is required.').max(200),
    bloodGroup: z
      .enum(['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-', 'UNKNOWN'])
      .optional()
      .default('UNKNOWN'),
    maritalStatus: z
      .enum(['SINGLE', 'MARRIED', 'DIVORCED', 'WIDOWED', 'OTHER', ''])
      .optional()
      .default(''),
    createInitialVisit: z.boolean().optional().default(true),
    visitType: z.enum(VISIT_TYPES).optional().default('NEW'),
    priority: z.enum(VISIT_PRIORITIES).optional().default('NORMAL'),
    assignedDoctorId: z.string().regex(objectIdRegex).optional().nullable(),
    recipientMode: z.enum(['ALL_OPD', 'SPECIFIC_USER', 'DEFAULT_ADMIN']).optional(),
    chiefComplaint: z.string().trim().max(300).optional().default(''),
    includeRegistrationFee: z.boolean().optional().default(true),
    includeConsultationFee: z.boolean().optional().default(true),
    requireRegistrationPaymentGate: z.boolean().optional().default(false),
    collectRegistrationPayment: z
      .object({
        paymentMethod: z.string().trim().min(2).max(40),
        amount: z.coerce.number().positive('Payment amount must be positive.').optional(),
        externalTransactionRef: z.string().trim().max(100).optional().default(''),
        notes: z.string().trim().max(300).optional().default(''),
        idempotencyKey: z.string().trim().min(4).max(120).optional(),
      })
      .optional(),
  })
);

export const updatePatientSchema = z.preprocess(
  normalizeNamePreprocess,
  z
    .object({
      fullName: z.string().trim().min(2, 'Full name is required.').max(160).optional(),
      sex: z.enum(SEX_VALUES).optional(),
      ageYears: z.coerce.number().min(0).max(130).optional().nullable(),
      phone: z.string().trim().min(7).max(30).optional(),
      address: z.string().trim().min(2).max(200).optional(),
      bloodGroup: z
        .enum(['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-', 'UNKNOWN'])
        .optional(),
      maritalStatus: z
        .enum(['SINGLE', 'MARRIED', 'DIVORCED', 'WIDOWED', 'OTHER', ''])
        .optional(),
    })
    .refine((d) => Object.keys(d).length > 0, {
      message: 'At least one demographic field must be updated.',
    })
);

export const searchPatientsQuerySchema = z.object({
  q: z.string().trim().max(100).optional(),
  preset: z.string().trim().max(40).optional(),
  datePreset: z.string().trim().max(40).optional(),
  date: z.string().trim().max(30).optional(),
  singleDate: z.string().trim().max(30).optional(),
  startDate: z.string().trim().max(30).optional(),
  endDate: z.string().trim().max(30).optional(),
  dateRanges: z.any().optional(),
  timezone: z.string().trim().max(80).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export const createVisitSchema = z.object({
  patientId: z.string().regex(objectIdRegex, 'Valid patientId is required.'),
  visitType: z.enum(VISIT_TYPES).optional().default('FOLLOW_UP'),
  priority: z.enum(VISIT_PRIORITIES).optional().default('NORMAL'),
  assignedDepartment: z.enum(DEPARTMENTS).optional().default('OPD'),
  assignedDoctorId: z.string().regex(objectIdRegex).optional().nullable(),
  chiefComplaint: z.string().trim().max(300).optional().default(''),
  includeRegistrationFee: z.boolean().optional().default(false),
  includeConsultationFee: z.boolean().optional().default(true),
  isReturningVisit: z.boolean().optional().default(false),
});

export const sendVisitToOpdSchema = z.object({
  assignedDoctorId: z.string().regex(objectIdRegex, 'Valid doctor ID is required.').optional().nullable(),
  recipientMode: z.enum(['ALL_OPD', 'SPECIFIC_USER', 'DEFAULT_ADMIN']).optional(),
  priority: z.enum(VISIT_PRIORITIES).optional(),
  chiefComplaint: z.string().trim().max(300).optional(),
});

export const listVisitsQuerySchema = z.object({
  q: z.string().trim().max(100).optional(),
  status: z.enum(['ALL', ...ALL_VISIT_STATUSES]).optional().default('ALL'),
  priority: z.enum(['ALL', ...VISIT_PRIORITIES]).optional().default('ALL'),
  date: z.string().trim().optional(),
  preset: z.string().trim().max(40).optional(),
  datePreset: z.string().trim().max(40).optional(),
  singleDate: z.string().trim().max(30).optional(),
  startDate: z.string().trim().max(30).optional(),
  endDate: z.string().trim().max(30).optional(),
  dateRanges: z.any().optional(),
  timezone: z.string().trim().max(80).optional(),
  sortBy: z.enum(['tokenNumber', 'createdAt', 'priority']).optional().default('tokenNumber'),
  sortDir: z.enum(['asc', 'desc']).optional().default('asc'),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(30),
});

export const updateVisitStatusSchema = z.object({
  status: z.enum(ALL_VISIT_STATUSES),
  note: z.string().trim().max(300).optional().default(''),
});

export const reactivatePatientCardSchema = z.object({
  visitType: z.enum(VISIT_TYPES).optional().default('FOLLOW_UP'),
  priority: z.enum(VISIT_PRIORITIES).optional().default('NORMAL'),
  assignedDoctorId: z.string().regex(objectIdRegex).optional().nullable(),
  chiefComplaint: z.string().trim().max(300).optional().default(''),
  includeConsultationFee: z.boolean().optional().default(false),
  demographics: z
    .object({
      fullName: z.string().trim().min(2, 'Full name is required.').max(160).optional(),
      sex: z.enum(SEX_VALUES).optional(),
      ageYears: z.coerce.number().min(0).max(130).optional().nullable(),
      phone: z.string().trim().min(7).max(30).optional(),
      address: z.string().trim().min(2).max(200).optional(),
    })
    .optional(),
});

export const qrLookupSchema = z.object({
  qrData: z.string().trim().min(2, 'QR token or patient reference is required.').max(600),
});
