import { z } from 'zod';
import { DEFAULT_PAYMENT_METHODS } from '../config/constants.js';

export const DATE_PRESETS = [
  'TODAY',
  'YESTERDAY',
  'THIS_WEEK',
  'LAST_WEEK',
  'THIS_MONTH',
  'LAST_MONTH',
  'SINGLE_DATE',
  'CUSTOM_RANGE',
  'MULTIPLE_RANGES',
  'ALL',
];

export const dateWindowQuerySchema = z.object({
  preset: z.enum(DATE_PRESETS).default('THIS_MONTH'),
  datePreset: z.string().trim().max(40).optional(),
  date: z.string().trim().max(30).optional(),
  singleDate: z.string().trim().max(30).optional(),
  startDate: z.string().trim().max(30).optional(),
  endDate: z.string().trim().max(30).optional(),
  dateRanges: z.any().optional(),
  timezone: z.string().trim().max(80).optional(),
});

export const financialReportQuerySchema = dateWindowQuerySchema.extend({
  section: z.enum(['ALL', 'LABORATORY', 'ULTRASOUND', 'MEDICINE', 'OVERALL']).default('ALL'),
  receptionistId: z.string().trim().max(40).optional(),
  paymentMethod: z.string().trim().max(40).optional(),
  status: z.enum(['ALL', 'COMPLETED', 'REVERSED']).optional().default('ALL'),
  format: z.enum(['json', 'pdf', 'xlsx']).default('json'),
  orientation: z.enum(['portrait', 'landscape']).optional(),
});

export const operationalReportQuerySchema = dateWindowQuerySchema.extend({
  type: z
    .enum([
      'PATIENT_REGISTRATION',
      'PATIENT_VISIT',
      'OPD_CONSULTATION',
      'LABORATORY',
      'RADIOLOGY',
      'MEDICINE_DISPENSING',
      'INVENTORY',
      'USER_ACTIVITY',
    ])
    .default('PATIENT_REGISTRATION'),
  format: z.enum(['json', 'pdf', 'xlsx']).default('json'),
  orientation: z.enum(['portrait', 'landscape']).optional(),
});

export const updateSettingsSchema = z.object({
  clinicNameEn: z.string().trim().min(2).max(160).optional(),
  clinicNameAm: z.string().trim().min(2).max(160).optional(),
  clinicLogoUrl: z
    .string()
    .trim()
    .max(500000)
    .refine(
      (v) =>
        !v ||
        v.startsWith('/') ||
        /^https?:\/\//i.test(v) ||
        /^data:image\/(png|jpeg|jpg|webp);base64,/i.test(v),
      'Logo URL must be http(s), relative path, or PNG/JPEG/WEBP base64 data URI.'
    )
    .optional(),
  address: z.string().trim().max(250).optional(),
  phone: z.string().trim().max(60).optional(),
  email: z.string().trim().max(120).optional(),
  currency: z.string().trim().min(2).max(10).optional(),
  timezone: z.string().trim().min(2).max(80).optional(),
  defaultLanguage: z.enum(['en', 'am']).optional(),
  defaultTheme: z.enum(['dark', 'light']).optional(),
  patientIdPrefix: z
    .string()
    .trim()
    .min(2)
    .max(8)
    .regex(/^[A-Za-z0-9]+$/, 'Prefix must be alphanumeric.')
    .optional(),
  receiptHeaderNote: z.string().trim().max(240).optional(),
  receiptFooterNote: z.string().trim().max(240).optional(),
  labReportHeaderNote: z.string().trim().max(240).optional(),
  labReportFooterNote: z.string().trim().max(240).optional(),
  appointmentSlotMinutes: z.coerce.number().int().min(5).max(240).optional(),
  allowAppointments: z.boolean().optional(),
  registrationFee: z.coerce.number().min(0).max(1000000).optional(),
  receptionMaxReportDays: z.coerce.number().int().min(1).max(3650).optional(),
  consultationFee: z.coerce.number().min(0).optional(),
  ultrasoundFee: z.coerce.number().min(0).max(1000000).optional(),
  bedAdmissionDailyFee: z.coerce.number().min(0).max(1000000).optional(),
  bedAdmissionLateGraceMinutes: z.coerce.number().int().min(0).max(720).optional(),
  allowPartialPayments: z.boolean().optional(),
  allowPartialDispensing: z.boolean().optional(),
  maxDiscountPercent: z.coerce.number().min(0).max(100).optional(),
  enabledPaymentMethods: z.array(z.string().trim().min(2).max(40)).min(1).optional(),
  lowStockDefaultThreshold: z.coerce.number().int().min(0).optional(),
  expiryAlertDays: z.coerce.number().int().min(1).max(730).optional(),
  ultrasoundExamTypes: z
    .array(z.string().trim().min(2).max(120))
    .min(1)
    .max(40)
    .optional(),
  ultrasoundServices: z
    .array(
      z.object({
        examinationType: z.string().trim().min(2).max(160),
        price: z.coerce.number().min(0).max(1000000),
        isActive: z.boolean().optional().default(true),
      })
    )
    .min(1)
    .max(60)
    .optional(),
});

const TEMPLATE_ACCENT_COLORS = ['cyan', 'teal', 'violet', 'blue', 'emerald', 'amber', 'rose', 'indigo'];

export const ultrasoundTemplateSectionSchema = z.object({
  key: z.string().trim().min(1, 'Section key is required.').max(80),
  title: z.string().trim().min(2, 'Section title must be at least 2 characters.').max(120),
  placeholder: z.string().trim().max(500).optional().default('Enter finding'),
  accentColor: z.enum(TEMPLATE_ACCENT_COLORS).optional().default('cyan'),
  required: z.boolean().optional().default(false),
  sortOrder: z.coerce.number().int().min(0).max(100).optional().default(0),
});

export const ultrasoundTemplateMeasurementSchema = z.object({
  key: z.string().trim().min(1, 'Measurement key is required.').max(80),
  label: z.string().trim().min(1, 'Measurement label is required.').max(120),
  unit: z.string().trim().max(32).optional().default(''),
  placeholder: z.string().trim().max(120).optional().default('Enter measurement'),
  referenceNote: z.string().trim().max(160).optional().default(''),
  required: z.boolean().optional().default(false),
  sortOrder: z.coerce.number().int().min(0).max(100).optional().default(0),
});

export const createUltrasoundTemplateSchema = z.object({
  code: z
    .string()
    .trim()
    .min(2)
    .max(64)
    .regex(/^[A-Za-z0-9_-]+$/, 'Template code must use letters, numbers, underscores, or hyphens.')
    .optional(),
  name: z.string().trim().min(2, 'Template name is required.').max(160),
  examinationType: z.string().trim().min(2, 'Examination type is required.').max(160),
  reportTitle: z.string().trim().min(2, 'Report title is required.').max(180),
  accentColor: z.enum(TEMPLATE_ACCENT_COLORS).optional().default('cyan'),
  description: z.string().trim().max(500).optional().default(''),
  indicationPlaceholder: z.string().trim().max(500).optional().default('Enter clinical indication / presenting symptoms'),
  techniquePlaceholder: z.string().trim().max(1000).optional().default('Enter examination technique, transducer type, and patient positioning'),
  sections: z.array(ultrasoundTemplateSectionSchema).min(1, 'At least one findings section is required.').max(25),
  measurements: z.array(ultrasoundTemplateMeasurementSchema).max(25).optional().default([]),
  impressionPlaceholder: z.string().trim().max(500).optional().default('Enter concise sonographic impression / conclusion'),
  recommendationsPlaceholder: z.string().trim().max(500).optional().default('Enter follow-up recommendations or clinical correlation'),
  isDefaultForType: z.boolean().optional().default(true),
  isActive: z.boolean().optional().default(true),
});

export const updateUltrasoundTemplateSchema = createUltrasoundTemplateSchema
  .omit({ code: true })
  .partial()
  .refine((d) => Object.keys(d).length > 0, {
    message: 'At least one template field must be provided.',
  });

export const toggleUltrasoundTemplateStatusSchema = z.object({
  isActive: z.boolean(),
});

export const listUltrasoundTemplatesQuerySchema = z.object({
  examinationType: z.string().trim().max(160).optional(),
  q: z.string().trim().max(120).optional(),
  status: z.enum(['ALL', 'ACTIVE', 'INACTIVE']).optional().default('ALL'),
});

export const executeDataResetSchema = z.object({
  categories: z
    .array(
      z.enum([
        'FINANCIAL_TRANSACTIONS',
        'PATIENT_RECORDS',
        'MEDICAL_HISTORY',
        'LABORATORY_HISTORY',
        'STOCK_QUANTITIES',
        'LOGIN_ACTIVITY',
      ])
    )
    .min(1, 'Select at least one category to reset.'),
  stockResetMode: z.enum(['ZERO', 'RESTORE_INITIAL']).optional().default('ZERO'),
  password: z.string().min(1, 'Administrative password is required.'),
  confirmPassword: z.string().min(1, 'Confirm administrative password is required.'),
  confirmedDestructive: z.boolean().refine((v) => v === true, {
    message: 'You must explicitly confirm this reset action.',
  }),
});

export const toggleDeveloperAccessSchema = z.object({
  isActive: z.boolean(),
});

export const restorePreviewSchema = z.object({
  mode: z.enum(['MERGE', 'OVERWRITE']).optional().default('MERGE'),
  conflictPolicy: z.enum(['SKIP', 'UPDATE']).optional().default('SKIP'),
});

export const restorePreviewUploadSchema = restorePreviewSchema.extend({
  fileName: z.string().trim().max(200).optional(),
  archiveBase64: z.string().min(10, 'Uploaded backup archive content is required.'),
});

export const restoreExecuteSchema = z.object({
  mode: z.enum(['MERGE', 'OVERWRITE']).optional().default('MERGE'),
  conflictPolicy: z.enum(['SKIP', 'UPDATE']).optional().default('SKIP'),
  password: z.string().optional().default(''),
  confirmPassword: z.string().optional().default(''),
  confirmedDestructive: z.boolean().optional().default(false),
});

export const restoreExecuteUploadSchema = restoreExecuteSchema.extend({
  fileName: z.string().trim().max(200).optional(),
  archiveBase64: z.string().min(10, 'Uploaded backup archive content is required.'),
});

export const defaultMethodsFallback = DEFAULT_PAYMENT_METHODS;

export const expirySettingsSchema = z.object({
  enabled: z.boolean().optional(),
  leadTime: z.coerce.number().int().min(1, 'Lead time must be at least 1.').max(3650, 'Lead time cannot exceed 3650.').optional(),
  unit: z.enum(['DAYS', 'WEEKS', 'MONTHS']).optional(),
});

export const expiryAlertsQuerySchema = z.object({
  status: z
    .enum(['ALL_ALERTS', 'ALL', 'EXPIRED', 'CRITICAL', 'URGENT', 'EXPIRING_SOON', 'SAFE'])
    .optional()
    .default('ALL_ALERTS'),
  category: z.string().trim().max(120).optional().default('ALL'),
  branch: z.string().trim().max(120).optional().default('ALL'),
  q: z.string().trim().max(120).optional().default(''),
  sortBy: z
    .enum(['expiryDate', 'daysRemaining', 'availableQuantity', 'purchaseValueAtRisk', 'medicineName'])
    .optional()
    .default('expiryDate'),
  sortDir: z.enum(['asc', 'desc']).optional().default('asc'),
  page: z.coerce.number().int().min(1).optional().default(1),
  limit: z.coerce.number().int().min(1).max(100).optional().default(20),
  includeSafe: z
    .union([z.boolean(), z.enum(['true', 'false'])])
    .optional()
    .transform((v) => v === true || v === 'true'),
});

export const drugStockProfitQuerySchema = dateWindowQuerySchema.extend({
  drugName: z.string().trim().max(120).optional().default(''),
  q: z.string().trim().max(120).optional().default(''),
  category: z.string().trim().max(120).optional().default('ALL'),
  branch: z.string().trim().max(120).optional().default('ALL'),
  status: z
    .enum(['ALL', 'COMPLETED', 'PARTIALLY_REFUNDED', 'REFUNDED', 'CANCELLED', 'VOIDED', 'MISSING_COST'])
    .optional()
    .default('ALL'),
  profitState: z
    .enum(['ALL', 'PROFIT', 'ZERO_PROFIT', 'LOSS', 'MISSING_COST', 'EXCLUDED'])
    .optional()
    .default('ALL'),
  format: z.enum(['json', 'pdf', 'xlsx']).optional().default('json'),
  orientation: z.enum(['portrait', 'landscape']).optional(),
});

export const migrateDrugCostsSchema = z.object({
  dryRun: z.boolean().optional().default(true),
});
