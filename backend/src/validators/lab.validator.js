import { z } from 'zod';

const objectIdRegex = /^[a-f\d]{24}$/i;

export const idParamSchema = z.object({
  id: z.string().regex(objectIdRegex, 'Invalid ID format.'),
});

export const listLabRequestsQuerySchema = z.object({
  q: z.string().trim().max(100).optional(),
  patientId: z.string().regex(objectIdRegex).optional(),
  date: z.string().trim().optional(),
  preset: z.string().trim().max(40).optional(),
  datePreset: z.string().trim().max(40).optional(),
  singleDate: z.string().trim().max(30).optional(),
  startDate: z.string().trim().max(30).optional(),
  endDate: z.string().trim().max(30).optional(),
  dateRanges: z.any().optional(),
  timezone: z.string().trim().max(80).optional(),
  testTypeId: z.string().regex(objectIdRegex).optional(),
  doctorId: z.string().regex(objectIdRegex).optional(),
  departmentType: z.enum(['ALL', 'LABORATORY', 'RADIOLOGY']).optional().default('ALL'),
  scope: z.enum(['ALL', 'ACTIVE', 'HISTORICAL']).optional().default('ALL'),
  reportStatus: z.enum(['ALL', 'FINALIZED', 'AMENDED']).optional().default('ALL'),
  workflowStatus: z
    .enum([
      'ALL',
      'REQUESTED',
      'PAYMENT_CONFIRMED',
      'SAMPLE_COLLECTED',
      'IN_TESTING',
      'RESULTS_READY',
      'CANCELLED',
    ])
    .optional()
    .default('ALL'),
  paymentStatus: z
    .enum(['ALL', 'UNPAID', 'PARTIALLY_PAID', 'PAID', 'WAIVED'])
    .optional()
    .default('ALL'),
  filterType: z.enum(['ALL', 'DRAFTS', 'RETURNED']).optional().default('ALL'),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(25),
});

export const listHistoricalReportsQuerySchema = z.object({
  q: z.string().trim().max(100).optional(),
  patientId: z.string().regex(objectIdRegex).optional(),
  date: z.string().trim().max(30).optional(),
  preset: z.string().trim().max(40).optional(),
  datePreset: z.string().trim().max(40).optional(),
  singleDate: z.string().trim().max(30).optional(),
  startDate: z.string().trim().max(30).optional(),
  endDate: z.string().trim().max(30).optional(),
  dateRanges: z.any().optional(),
  timezone: z.string().trim().max(80).optional(),
  testTypeId: z.string().regex(objectIdRegex).optional(),
  departmentType: z.enum(['ALL', 'LABORATORY', 'RADIOLOGY']).optional().default('ALL'),
  reportStatus: z.enum(['ALL', 'FINALIZED', 'AMENDED']).optional().default('ALL'),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(25),
});

export const searchHistoryPatientsQuerySchema = z.object({
  q: z.string().trim().max(100).optional(),
  limit: z.coerce.number().int().min(1).max(30).default(15),
});

export const collectSampleSchema = z.object({
  sampleType: z.string().trim().min(2, 'Sample type is required.').max(60),
  sampleNotes: z.string().trim().max(300).optional().default(''),
});

export const returnLabForPaymentSchema = z.object({
  reason: z.string().trim().min(3, 'Reason is required.').max(240).optional().default('Unpaid laboratory/radiology investigation fee'),
});

export const generateInterpretationSchema = z.object({
  labRequestItemId: z.string().regex(objectIdRegex, 'Valid labRequestItemId is required.'),
  parameters: z
    .array(
      z.object({
        key: z.string().trim().min(1).max(60),
        label: z.string().trim().min(1).max(120),
        value: z.string().trim().max(200).optional().default(''),
        unit: z.string().trim().max(40).optional().default(''),
        referenceRange: z.string().trim().max(120).optional().default(''),
        flag: z.string().trim().max(32).optional(),
        inputType: z.enum(['NUMBER', 'TEXT', 'SELECT']).optional(),
      })
    )
    .optional()
    .default([]),
  examinationType: z.string().trim().max(160).optional().default(''),
  clinicalIndication: z.string().trim().max(500).optional().default(''),
  technique: z.string().trim().max(1000).optional().default(''),
  radiologyFindings: z.string().trim().max(3000).optional().default(''),
  impression: z.string().trim().max(1500).optional().default(''),
  recommendations: z.string().trim().max(1500).optional().default(''),
  limitations: z.string().trim().max(1500).optional().default(''),
});

export const saveLabResultSchema = z.object({
  labRequestItemId: z.string().regex(objectIdRegex, 'Valid labRequestItemId is required.'),
  expectedVersion: z.coerce.number().int().min(1).optional(),
  isAutoSave: z.boolean().optional().default(false),
  parameters: z
    .array(
      z.object({
        key: z.string().trim().min(1).max(60),
        label: z.string().trim().min(1).max(120),
        value: z.string().trim().max(200).optional().default(''),
        unit: z.string().trim().max(40).optional().default(''),
        referenceRange: z.string().trim().max(120).optional().default(''),
        flag: z
          .enum([
            'PENDING',
            'NORMAL',
            'LOW',
            'HIGH',
            'CRITICAL_HIGH',
            'CRITICAL_LOW',
            'CRITICAL',
            'ABNORMAL',
            'POSITIVE',
            'NEGATIVE',
            'REACTIVE',
            'NON_REACTIVE',
            'INDETERMINATE',
            'NOT_APPLICABLE',
            'REFERENCE_RANGE_MISSING',
          ])
          .optional(),
        comment: z.string().trim().max(300).optional().default(''),
        interpretation: z.string().trim().max(2500).optional().default(''),
      })
    )
    .optional()
    .default([]),
  interpretation: z.string().trim().max(5000).optional().default(''),
  structuredInterpretation: z.any().optional().nullable(),
  examinationType: z.string().trim().max(160).optional().default(''),
  clinicalIndication: z.string().trim().max(500).optional().default(''),
  technique: z.string().trim().max(1000).optional().default(''),
  radiologyFindings: z.string().trim().max(3000).optional().default(''),
  impression: z.string().trim().max(1500).optional().default(''),
  recommendations: z.string().trim().max(1500).optional().default(''),
  limitations: z.string().trim().max(1500).optional().default(''),
  attachments: z
    .array(
      z.object({
        name: z.string().trim().min(1).max(120),
        url: z.string().trim().min(1).max(500),
        mimeType: z.string().trim().max(80).optional().default(''),
      })
    )
    .optional(),
});

export const finalizeLabReportSchema = z.preprocess(
  (v) => v ?? {},
  z.object({
    recipientMode: z
      .enum(['ALL', 'SELECTED', 'RETURN_TO_SENDER', 'ALL_OPD', 'DEFAULT_ADMIN', 'SPECIFIC_USER'])
      .optional()
      .default('ALL'),
    recipientDoctorIds: z.array(z.string().regex(objectIdRegex, 'Invalid OPD doctor ID.')).optional().default([]),
    recipientUserId: z.string().regex(objectIdRegex, 'Invalid recipient user ID.').optional().nullable(),
  })
);

export const amendLabResultSchema = saveLabResultSchema.extend({
  reason: z.string().trim().min(3, 'Amendment reason is required.').max(300),
});

export const createCategorySchema = z.object({
  code: z.string().trim().min(2).max(20),
  nameEn: z.string().trim().min(2).max(100),
  nameAm: z.string().trim().max(100).optional().default(''),
  departmentType: z.enum(['LABORATORY', 'RADIOLOGY']).default('LABORATORY'),
  description: z.string().trim().max(400).optional().default(''),
  sortOrder: z.coerce.number().int().min(0).max(9999).optional().default(100),
  accentColor: z.string().trim().max(30).optional().default('teal'),
  isActive: z.boolean().optional().default(true),
});

export const updateCategorySchema = createCategorySchema
  .partial()
  .refine((d) => Object.keys(d).length > 0, {
    message: 'At least one category field must be provided for update.',
  });

const nullableNum = z.preprocess((v) => {
  if (v === '' || v === null || v === undefined) return null;
  const n = Number(v);
  return Number.isNaN(n) ? v : n;
}, z.number().nullable().optional());

const sexAgeRangeSchema = z
  .object({
    sex: z.enum(['MALE', 'FEMALE', 'BOTH', 'ANY']).optional().default('ANY'),
    ageGroup: z.enum(['ALL', 'ADULT', 'CHILD', 'CUSTOM']).optional().default('ALL'),
    minAge: nullableNum,
    maxAge: nullableNum,
    isPregnant: z.boolean().optional().default(false),
    minNormal: nullableNum,
    maxNormal: nullableNum,
    criticalMin: nullableNum,
    criticalMax: nullableNum,
    qualitativeReference: z.string().trim().max(120).optional().default(''),
    referenceRangeText: z.string().trim().max(160).optional().default(''),
  })
  .superRefine((r, ctx) => {
    if (r.minAge != null && r.maxAge != null && r.minAge > r.maxAge) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Minimum age cannot exceed maximum age.',
        path: ['minAge'],
      });
    }
    if (r.minNormal != null && r.maxNormal != null && r.minNormal > r.maxNormal) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Minimum reference value cannot exceed maximum reference value.',
        path: ['minNormal'],
      });
    }
    if (r.criticalMin != null && r.criticalMax != null && r.criticalMin > r.criticalMax) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Critical minimum cannot exceed critical maximum.',
        path: ['criticalMin'],
      });
    }
  });

const paramInterpretationTemplateSchema = z
  .object({
    normal: z.string().trim().max(1500).optional().default(''),
    low: z.string().trim().max(1500).optional().default(''),
    high: z.string().trim().max(1500).optional().default(''),
    positive: z.string().trim().max(1500).optional().default(''),
    negative: z.string().trim().max(1500).optional().default(''),
    abnormal: z.string().trim().max(1500).optional().default(''),
    clinicalSignificance: z.string().trim().max(1500).optional().default(''),
    limitations: z.string().trim().max(1500).optional().default(''),
  })
  .optional();

const wholeTestInterpretationTemplateSchema = z
  .object({
    normal: z.string().trim().max(2000).optional().default(''),
    commonAbnormal: z.string().trim().max(2000).optional().default(''),
    clinicalSignificance: z.string().trim().max(2000).optional().default(''),
    limitations: z.string().trim().max(2000).optional().default(''),
    samplePatterns: z
      .array(
        z.object({
          label: z.string().trim().max(120).default(''),
          patternKey: z.string().trim().max(40).default(''),
          templateText: z.string().trim().max(2000).default(''),
        })
      )
      .max(20)
      .optional()
      .default([]),
  })
  .optional();

const paramTemplateSchema = z
  .object({
    key: z.string().trim().min(1).max(60),
    labelEn: z.string().trim().min(1).max(120),
    labelAm: z.string().trim().max(120).optional().default(''),
    unit: z.string().trim().max(40).optional().default(''),
    referenceRangeText: z.string().trim().max(160).optional().default(''),
    qualitativeReference: z.string().trim().max(120).optional().default(''),
    minNormal: nullableNum,
    maxNormal: nullableNum,
    criticalMin: nullableNum,
    criticalMax: nullableNum,
    sexRanges: z.array(sexAgeRangeSchema).optional().default([]),
    interpretationTemplates: paramInterpretationTemplateSchema,
    inputType: z.enum(['NUMBER', 'TEXT', 'SELECT']).optional().default('TEXT'),
    options: z.array(z.string().trim()).optional().default([]),
  })
  .superRefine((p, ctx) => {
    if (p.minNormal != null && p.maxNormal != null && p.minNormal > p.maxNormal) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `Parameter "${p.labelEn || p.key}": min normal cannot exceed max normal.`,
        path: ['minNormal'],
      });
    }
    if (p.criticalMin != null && p.criticalMax != null && p.criticalMin > p.criticalMax) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `Parameter "${p.labelEn || p.key}": critical min cannot exceed critical max.`,
        path: ['criticalMin'],
      });
    }
  });

const parseNullablePriceCreate = z.preprocess((val) => {
  if (val === '' || val === null || val === undefined) return null;
  return Number(val);
}, z.number({ invalid_type_error: 'Price must be a valid number.' }).min(0).nullable());

const parseNullablePriceUpdate = z.preprocess((val) => {
  if (val === undefined) return undefined;
  if (val === '' || val === null) return null;
  return Number(val);
}, z.number({ invalid_type_error: 'Price must be a valid number.' }).min(0).nullable().optional());

const parseNullableObjectId = z.preprocess((val) => {
  if (val === undefined) return undefined;
  if (val === '' || val === null) return null;
  return String(val).trim();
}, z.string().regex(objectIdRegex, 'Valid parentPackageId is required.').nullable().optional());

const testTypeFieldsBase = {
  code: z.string().trim().min(2).max(30),
  categoryId: z.string().regex(objectIdRegex, 'Valid categoryId is required.'),
  nameEn: z.string().trim().min(2).max(140),
  nameAm: z.string().trim().max(140).optional().default(''),
  sampleType: z.enum(['BLOOD', 'URINE', 'STOOL', 'SPUTUM', 'SWAB', 'IMAGING', 'OTHER']).default('BLOOD'),
  turnaroundMinutes: z.coerce.number().int().min(1).max(10080).optional().default(60),
  description: z.string().trim().max(400).optional().default(''),
  sortOrder: z.coerce.number().int().min(0).max(9999).optional().default(100),
  isPackage: z.boolean().optional().default(false),
  individuallySelectable: z.boolean().optional().default(true),
  parentPackageId: parseNullableObjectId,
  includedComponents: z.array(z.string().trim().min(1).max(160)).max(50).optional().default([]),
  parameterTemplates: z.array(paramTemplateSchema).optional().default([]),
  interpretationMode: z.enum(['WHOLE_TEST', 'PER_PARAMETER']).optional(),
  wholeTestInterpretationTemplates: wholeTestInterpretationTemplateSchema,
  isActive: z.boolean().optional().default(true),
};

export const createTestTypeSchema = z.object({
  ...testTypeFieldsBase,
  price: parseNullablePriceCreate,
});

export const updateTestTypeSchema = z
  .object({
    ...testTypeFieldsBase,
    price: parseNullablePriceUpdate,
  })
  .partial()
  .refine((d) => Object.keys(d).length > 0, {
    message: 'At least one field must be provided for update.',
  });
