import { z } from 'zod';

const objectIdRegex = /^[a-f\d]{24}$/i;

export const visitIdParamSchema = z.object({
  visitId: z.string().regex(objectIdRegex, 'Invalid visit ID format.'),
});

const draftSectionEnum = z.enum([
  'vitals',
  'consultation',
  'ultrasound',
  'investigations',
  'prescription',
  'admission',
  'allergy',
]);

export const draftSectionParamSchema = z.object({
  visitId: z.string().regex(objectIdRegex, 'Invalid visit ID format.'),
  section: draftSectionEnum,
});

export const saveWorkspaceDraftSchema = z
  .object({
    patientId: z.string().regex(objectIdRegex, 'Invalid patient ID format.').optional().nullable(),
    consultationId: z.string().regex(objectIdRegex, 'Invalid consultation ID format.').optional().nullable(),
    activeTab: z.string().trim().max(40).optional(),
    section: draftSectionEnum.optional(),
    data: z.record(z.any()).optional().nullable(),
    clientSeq: z.coerce.number().int().min(0).optional(),
    sections: z.record(draftSectionEnum, z.record(z.any()).nullable()).optional(),
    clientSeqs: z.record(draftSectionEnum, z.coerce.number().int().min(0)).optional(),
  })
  .refine(
    (val) => Boolean(val.section && val.data !== undefined) || Boolean(val.sections && Object.keys(val.sections).length > 0) || val.activeTab !== undefined,
    { message: 'Provide a section payload, sections map, or activeTab to save.' }
  );

export const patientIdParamSchema = z.object({
  patientId: z.string().regex(objectIdRegex, 'Invalid patient ID format.'),
});

export const idParamSchema = z.object({
  id: z.string().regex(objectIdRegex, 'Invalid ID format.'),
});

export const startConsultationFromHistorySchema = z.object({
  visitType: z.enum(['FOLLOW_UP', 'NEW', 'EMERGENCY']).optional().default('FOLLOW_UP'),
  priority: z.enum(['NORMAL', 'URGENT', 'EMERGENCY']).optional().default('NORMAL'),
  chiefComplaint: z.string().trim().max(300).optional().default(''),
  forceNew: z.boolean().optional().default(false),
});

export const vitalSignsSchema = z
  .object({
    bloodPressureSystolic: z.coerce.number().min(40).max(300).optional().nullable(),
    bloodPressureDiastolic: z.coerce.number().min(20).max(200).optional().nullable(),
    temperatureC: z.coerce.number().min(30).max(45).optional().nullable(),
    weightKg: z.coerce.number().min(0.5).max(400).optional().nullable(),
    heightCm: z.coerce.number().min(20).max(260).optional().nullable(),
    pulseBpm: z.coerce.number().min(20).max(250).optional().nullable(),
    respiratoryRate: z.coerce.number().min(5).max(80).optional().nullable(),
    spo2Percent: z.coerce.number().min(40).max(100).optional().nullable(),
    customMeasurements: z
      .array(
        z.object({
          label: z.string().trim().min(1).max(60),
          value: z.string().trim().min(1).max(60),
          unit: z.string().trim().max(24).optional().default(''),
        })
      )
      .optional()
      .default([]),
    notes: z.string().trim().max(400).optional().default(''),
  })
  .refine(
    (d) =>
      d.bloodPressureSystolic != null ||
      d.bloodPressureDiastolic != null ||
      d.temperatureC != null ||
      d.weightKg != null ||
      d.heightCm != null ||
      d.pulseBpm != null ||
      d.respiratoryRate != null ||
      d.spo2Percent != null ||
      (d.customMeasurements && d.customMeasurements.length > 0),
    { message: 'At least one vital sign measurement is required.' }
  );

export const allergySchema = z.object({
  visitId: z.string().regex(objectIdRegex).optional().nullable(),
  allergen: z.string().trim().min(2, 'Allergen is required.').max(120),
  category: z.enum(['MEDICATION', 'FOOD', 'ENVIRONMENTAL', 'OTHER']).optional().default('MEDICATION'),
  severity: z.enum(['MILD', 'MODERATE', 'SEVERE', 'LIFE_THREATENING']).optional().default('MODERATE'),
  reaction: z.string().trim().max(200).optional().default(''),
  status: z.enum(['ACTIVE', 'INACTIVE', 'RESOLVED']).optional().default('ACTIVE'),
});

const diagnosisItemSchema = z.object({
  description: z.string().trim().min(2, 'Diagnosis description is required.').max(300),
  icd10Code: z.string().trim().max(20).optional().default(''),
  diagnosisType: z.enum(['PROVISIONAL', 'CONFIRMED', 'DIFFERENTIAL']).optional().default('PROVISIONAL'),
  isPrimary: z.boolean().optional().default(false),
  notes: z.string().trim().max(400).optional().default(''),
});

export const consultationSchema = z.object({
  chiefComplaint: z.string().trim().max(1000).optional().default(''),
  historyOfPresentIllness: z.string().trim().max(3000).optional().default(''),
  relevantMedicalHistory: z.string().trim().max(2000).optional().default(''),
  physicalExamination: z.string().trim().max(3000).optional().default(''),
  clinicalFindings: z.string().trim().max(3000).optional().default(''),
  assessment: z.string().trim().max(2000).optional().default(''),
  treatmentPlan: z.string().trim().max(3000).optional().default(''),
  followUpInstructions: z.string().trim().max(1500).optional().default(''),
  followUpDate: z.string().trim().optional().nullable(),
  clinicalStatus: z.enum(['DRAFT', 'FINALIZED']).optional().default('DRAFT'),
  diagnoses: z.array(diagnosisItemSchema).optional().default([]),
});

export const amendConsultationSchema = consultationSchema.extend({
  correctionReason: z.string().trim().min(5, 'Correction reason is required for finalized records.').max(300),
});

export const createLabRequestSchema = z.object({
  patientId: z.string().regex(objectIdRegex, 'Valid patientId is required.').optional(),
  visitId: z.string().regex(objectIdRegex, 'Valid visitId is required.'),
  consultationId: z.string().regex(objectIdRegex, 'Valid consultationId is required.').optional().nullable(),
  priority: z.enum(['ROUTINE', 'URGENT', 'STAT']).optional().default('ROUTINE'),
  clinicalNotes: z.string().trim().max(500).optional().default(''),
  recipientMode: z
    .enum(['ALL_LAB', 'ALL_RADIOLOGY', 'SPECIFIC_USER', 'DEFAULT_ADMIN'])
    .optional(),
  recipientUserId: z.string().regex(objectIdRegex, 'Invalid recipient user ID.').optional().nullable(),
  testTypeIds: z
    .array(z.string().regex(objectIdRegex))
    .min(1, 'Select at least one laboratory or radiology test.'),
});

export const createPrescriptionSchema = z.object({
  patientId: z.string().regex(objectIdRegex, 'Valid patientId is required.').optional(),
  visitId: z.string().regex(objectIdRegex, 'Valid visitId is required.'),
  consultationId: z.string().regex(objectIdRegex, 'Valid consultationId is required.').optional().nullable(),
  prescriptionMethod: z
    .enum(['CLINIC_PHARMACY', 'EXTERNAL_MANUAL'])
    .optional()
    .default('CLINIC_PHARMACY'),
  idempotencyKey: z.string().trim().max(120).optional().default(''),
  clinicalNotes: z.string().trim().max(500).optional().default(''),
  items: z
    .array(
      z.object({
        medicineId: z.string().regex(objectIdRegex).optional().nullable(),
        medicineName: z.string().trim().min(2, 'Medicine name is required.').max(140),
        strength: z.string().trim().max(60).optional().default(''),
        dosage: z.string().trim().min(1, 'Dosage is required.').max(80),
        frequency: z.string().trim().min(1, 'Frequency is required.').max(80),
        durationDays: z.coerce.number().int().min(1).max(365),
        quantity: z.coerce.number().int().min(1).max(1000),
        route: z
          .enum(['ORAL', 'TOPICAL', 'INJECTION', 'IV', 'IM', 'SC', 'OPHTHALMIC', 'OTIC', 'NASAL', 'INHALATION', 'RECTAL', 'OTHER'])
          .optional()
          .default('ORAL'),
        instructions: z.string().trim().max(300).optional().default(''),
      })
    )
    .min(1, 'At least one prescribed medicine is required.'),
});

export const savePrescriptionDraftSchema = z.object({
  visitId: z.string().regex(objectIdRegex, 'Valid visitId is required.'),
  prescriptionMethod: z
    .enum(['CLINIC_PHARMACY', 'EXTERNAL_MANUAL'])
    .optional()
    .default('CLINIC_PHARMACY'),
  clinicalNotes: z.string().trim().max(500).optional().default(''),
  items: z
    .array(
      z.object({
        medicineId: z.string().regex(objectIdRegex).optional().nullable(),
        medicineName: z.string().trim().max(140).optional().default(''),
        strength: z.string().trim().max(60).optional().default(''),
        dosageForm: z.string().trim().max(40).optional().default(''),
        dosage: z.string().trim().max(80).optional().default(''),
        frequency: z.string().trim().max(80).optional().default(''),
        durationDays: z.coerce.number().int().min(1).max(365).optional().default(5),
        quantity: z.coerce.number().int().min(1).max(1000).optional().default(1),
        route: z
          .enum(['ORAL', 'TOPICAL', 'INJECTION', 'IV', 'IM', 'SC', 'OPHTHALMIC', 'OTIC', 'NASAL', 'INHALATION', 'RECTAL', 'OTHER'])
          .optional()
          .default('ORAL'),
        instructions: z.string().trim().max(300).optional().default(''),
      })
    )
    .min(1, 'Select at least one medicine to save a prescription draft.'),
});

export const returnForPaymentSchema = z.object({
  reason: z.string().trim().min(3, 'Reason for payment return is required.').max(240).optional().default('Required payment for clinic services'),
  invoiceId: z.string().regex(objectIdRegex, 'Invalid invoiceId.').optional(),
  amount: z.coerce.number().min(0).max(1000000).optional(),
  recipientMode: z
    .enum(['RETURN_TO_SENDER', 'ALL_RECEPTION', 'SPECIFIC_USER', 'DEFAULT_ADMIN'])
    .optional(),
  recipientUserId: z.string().regex(objectIdRegex, 'Invalid recipient user ID.').optional().nullable(),
});

const safeImageUrlSchema = z
  .string()
  .trim()
  .max(2500000)
  .refine(
    (v) =>
      v.startsWith('/') ||
      /^https?:\/\//i.test(v) ||
      /^data:image\/(png|jpeg|jpg|webp);base64,/i.test(v),
    'Attachment must be an http(s) URL or a valid PNG/JPG/WEBP base64 image.'
  );

const ultrasoundAttachmentSchema = z.object({
  name: z.string().trim().min(1).max(120),
  url: safeImageUrlSchema,
  mimeType: z.string().trim().max(80).optional().default(''),
});

const structuredFindingInputSchema = z.object({
  key: z.string().trim().max(80).optional().default(''),
  title: z.string().trim().min(1, 'Finding section title is required.').max(120),
  value: z.string().trim().max(2000).optional().default(''),
  placeholder: z.string().trim().max(500).optional().default(''),
  required: z.boolean().optional().default(false),
  accentColor: z.string().trim().max(32).optional().default('cyan'),
});

const measurementValueInputSchema = z.object({
  key: z.string().trim().max(80).optional().default(''),
  label: z.string().trim().min(1, 'Measurement label is required.').max(120),
  value: z.string().trim().max(120).optional().default(''),
  unit: z.string().trim().max(32).optional().default(''),
  referenceNote: z.string().trim().max(160).optional().default(''),
  required: z.boolean().optional().default(false),
});

const isUntouchedPlaceholder = (val) =>
  typeof val === 'string' &&
  (/^\s*enter\s+(finding|measurement|clinical|concise|follow-up|examination)/i.test(val) ||
    /^\s*\[enter\b/i.test(val));

export const createUltrasoundRequestSchema = z.object({
  patientId: z.string().regex(objectIdRegex, 'Valid patientId is required.').optional(),
  visitId: z.string().regex(objectIdRegex, 'Valid visitId is required.'),
  consultationId: z.string().regex(objectIdRegex, 'Valid consultationId is required.').optional().nullable(),
  examinationType: z.string().trim().min(2, 'Examination type is required.').max(160),
  clinicalIndication: z.string().trim().max(800).optional().default(''),
  priority: z.enum(['ROUTINE', 'URGENT', 'STAT']).optional().default('ROUTINE'),
  recipientMode: z
    .enum(['ALL_RADIOLOGY', 'ALL_LAB', 'SPECIFIC_USER', 'DEFAULT_ADMIN'])
    .optional(),
  recipientUserId: z.string().regex(objectIdRegex, 'Invalid recipient user ID.').optional().nullable(),
  idempotencyKey: z.string().trim().max(120).optional(),
});

export const cancelUltrasoundRequestSchema = z.object({
  reason: z.string().trim().min(3).max(300).optional().default('Cancelled by clinician'),
});

export const listUltrasoundRequestsQuerySchema = z.object({
  patientId: z.string().regex(objectIdRegex).optional(),
  visitId: z.string().regex(objectIdRegex).optional(),
  paymentStatus: z
    .enum(['ALL', 'AWAITING_PAYMENT', 'UNPAID', 'PAID', 'WAIVED'])
    .optional()
    .default('ALL'),
  status: z
    .enum([
      'ALL',
      'REQUESTED',
      'AWAITING_PAYMENT',
      'PAID',
      'EXAMINATION_IN_PROGRESS',
      'REPORT_FINALIZED',
      'IN_PROGRESS',
      'COMPLETED',
      'CANCELLED',
    ])
    .optional()
    .default('ALL'),
  limit: z.coerce.number().int().min(1).max(100).optional().default(40),
});

const ultrasoundBaseSchema = z.object({
  patientId: z.string().regex(objectIdRegex, 'Valid patientId is required.'),
  visitId: z.string().regex(objectIdRegex, 'Valid visitId is required.'),
  ultrasoundRequestId: z.string().regex(objectIdRegex, 'Invalid ultrasoundRequestId format.').optional().nullable(),
  templateId: z.string().regex(objectIdRegex, 'Invalid templateId format.').optional().nullable(),
  templateNameSnapshot: z.string().trim().max(160).optional().default(''),
  templateVersionSnapshot: z.coerce.number().int().min(1).optional().nullable(),
  reportMode: z
    .enum(['STANDARD_TEMPLATE', 'WORD_EDITOR', 'STRUCTURED_TEMPLATE'])
    .optional()
    .default('STANDARD_TEMPLATE'),
  standardTemplateKey: z.string().trim().max(100).optional().default(''),
  standardTemplateCategory: z.string().trim().max(80).optional().default(''),
  reportTitle: z.string().trim().max(180).optional().default(''),
  examinationType: z.string().trim().min(2, 'Examination type is required.').max(160),
  examinationDate: z.string().trim().optional().nullable(),
  clinicalIndication: z.string().trim().max(1000).optional().default(''),
  technique: z.string().trim().max(2000).optional().default(''),
  comparison: z.string().trim().max(1000).optional().default(''),
  structuredFindings: z.array(structuredFindingInputSchema).max(30).optional().default([]),
  measurements: z.array(measurementValueInputSchema).max(30).optional().default([]),
  findings: z.string().trim().max(20000).optional().default(''),
  richReportHtml: z.string().max(120000).optional().default(''),
  clinicianReviewedTemplate: z.boolean().optional().default(false),
  impression: z.string().trim().max(3000).optional().default(''),
  recommendations: z.string().trim().max(2000).optional().default(''),
  attachments: z.array(ultrasoundAttachmentSchema).max(4).optional().default([]),
  reportStatus: z.enum(['DRAFT', 'FINALIZED']).optional().default('DRAFT'),
});

const stripHtmlPlain = (html = '') =>
  String(html || '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();

export const createUltrasoundReportSchema = ultrasoundBaseSchema.superRefine((val, ctx) => {
  if (val.reportStatus === 'FINALIZED') {
    const mode = val.reportMode || 'STANDARD_TEMPLATE';
    if (mode === 'WORD_EDITOR') {
      const richPlain = stripHtmlPlain(val.richReportHtml);
      if (richPlain.length < 5 && !val.findings?.trim() && !val.impression?.trim()) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['richReportHtml'],
          message: 'Enter or paste ultrasound report content before finalizing.',
        });
      }
      return;
    }

    const sections = val.structuredFindings || [];
    const meas = val.measurements || [];
    const hasStructuredValue = sections.some((s) => s.value?.trim() && !isUntouchedPlaceholder(s.value));

    if (mode === 'STRUCTURED_TEMPLATE' || sections.length > 0 || meas.length > 0) {
      sections.forEach((sec, idx) => {
        if (isUntouchedPlaceholder(sec.value)) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['structuredFindings', idx, 'value'],
            message: `Replace placeholder text for "${sec.title}" before finalizing.`,
          });
        }
        if (sec.required && !sec.value?.trim()) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['structuredFindings', idx, 'value'],
            message: `Required section "${sec.title}" must be documented before finalizing.`,
          });
        }
      });

      meas.forEach((m, idx) => {
        if (isUntouchedPlaceholder(m.value)) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['measurements', idx, 'value'],
            message: `Replace placeholder text for measurement "${m.label}".`,
          });
        }
        if (m.required && !m.value?.trim()) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['measurements', idx, 'value'],
            message: `Required measurement "${m.label}" must be entered before finalizing.`,
          });
        }
      });
    }

    if (!val.findings?.trim() && !hasStructuredValue) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['findings'],
        message: 'Ultrasound findings are required before finalizing the report.',
      });
    }
    if (isUntouchedPlaceholder(val.impression) || !val.impression?.trim()) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['impression'],
        message: 'Impression / conclusion is required before finalizing the report.',
      });
    }
  }
});

export const updateUltrasoundReportSchema = ultrasoundBaseSchema
  .omit({ patientId: true, visitId: true })
  .partial()
  .refine((d) => Object.keys(d).length > 0, {
    message: 'At least one field must be provided to update the ultrasound report.',
  });

export const amendUltrasoundReportSchema = z.object({
  reason: z.string().trim().min(3, 'Amendment reason is required.').max(400),
  reportMode: z.enum(['STANDARD_TEMPLATE', 'WORD_EDITOR', 'STRUCTURED_TEMPLATE']).optional(),
  reportTitle: z.string().trim().max(180).optional(),
  examinationType: z.string().trim().min(2).max(160).optional(),
  clinicalIndication: z.string().trim().max(1000).optional(),
  technique: z.string().trim().max(2000).optional(),
  comparison: z.string().trim().max(1000).optional(),
  structuredFindings: z.array(structuredFindingInputSchema).max(30).optional(),
  measurements: z.array(measurementValueInputSchema).max(30).optional(),
  findings: z.string().trim().max(20000).optional(),
  richReportHtml: z.string().max(120000).optional(),
  impression: z.string().trim().max(3000).optional(),
  recommendations: z.string().trim().max(2000).optional(),
});

export const listUltrasoundQuerySchema = z.object({
  patientId: z.string().regex(objectIdRegex).optional(),
  visitId: z.string().regex(objectIdRegex).optional(),
  status: z.enum(['ALL', 'DRAFT', 'FINALIZED']).optional().default('ALL'),
  q: z.string().trim().max(120).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional().default(40),
});

// Option A: Manual Digital Prescription schemas
export const manualDigitalDraftSchema = z.object({
  visitId: z.string().regex(objectIdRegex, 'Valid visitId is required.'),
  patientId: z.string().regex(objectIdRegex).optional().nullable(),
  draftId: z.string().regex(objectIdRegex).optional().nullable(),
  manualText: z.string().max(10000).refine((v) => String(v || '').trim().length > 0, {
    message: 'Please write prescription text before saving a draft.',
  }),
  clinicalNotes: z.string().trim().max(500).optional().default(''),
});

export const approveSendManualRxSchema = z.object({
  visitId: z.string().regex(objectIdRegex, 'Valid visitId is required.'),
  patientId: z.string().regex(objectIdRegex).optional().nullable(),
  draftId: z.string().regex(objectIdRegex).optional().nullable(),
  manualText: z.string().max(10000).refine((v) => String(v || '').trim().length >= 3, {
    message: 'Please write the complete prescription before sending.',
  }),
  clinicalNotes: z.string().trim().max(500).optional().default(''),
  approved: z.boolean().refine((v) => v === true, {
    message: 'Doctor approval is required before sending to Reception.',
  }),
  idempotencyKey: z.string().trim().max(120).optional().default(''),
  selectedMedicines: z
    .array(
      z.object({
        medicineId: z.string().regex(objectIdRegex, 'Valid medicineId is required.'),
        medicineName: z.string().trim().max(160).optional().default(''),
        strength: z.string().trim().max(60).optional().default(''),
        requestedQty: z.coerce.number().int().min(1).max(1000).default(1),
        availableQtyAtCheck: z.coerce.number().int().min(0).optional().default(0),
        sellingPriceAtCheck: z.coerce.number().min(0).optional().default(0),
        dosage: z.string().trim().max(80).optional().default(''),
        frequency: z.string().trim().max(80).optional().default(''),
        durationDays: z.coerce.number().int().min(1).max(365).optional().default(1),
        instructions: z.string().trim().max(300).optional().default(''),
        source: z.literal('PHARMACY_SEARCH').optional().default('PHARMACY_SEARCH'),
      })
    )
    .optional()
    .default([]),
  manualEntries: z
    .array(
      z.object({
        medicineName: z.string().trim().min(1).max(160),
        dosage: z.string().trim().max(80).optional().default(''),
        frequency: z.string().trim().max(80).optional().default(''),
        duration: z.string().trim().max(80).optional().default(''),
        instructions: z.string().trim().max(300).optional().default(''),
        source: z.literal('MANUAL_TEXT').optional().default('MANUAL_TEXT'),
      })
    )
    .optional()
    .default([]),
  stockSearchLog: z
    .array(
      z.object({
        query: z.string().trim().max(120).optional().default(''),
        medicineId: z.string().regex(objectIdRegex).optional().nullable(),
        medicineName: z.string().trim().max(160).optional().default(''),
        availableQtyAtCheck: z.coerce.number().int().min(0).optional().default(0),
        sellingPriceAtCheck: z.coerce.number().min(0).optional().default(0),
        status: z.enum(['AVAILABLE', 'OUT_OF_STOCK']).optional().default('AVAILABLE'),
      })
    )
    .optional()
    .default([]),
});

export const issueManualPatientCopySchema = z.object({
  visitId: z.string().regex(objectIdRegex, 'Valid visitId is required.'),
  patientId: z.string().regex(objectIdRegex).optional().nullable(),
  originalPrescriptionId: z.string().regex(objectIdRegex).optional().nullable(),
  manualText: z.string().max(10000).refine((v) => String(v || '').trim().length >= 3, {
    message: 'Please write the manual prescription content.',
  }),
  clinicalNotes: z.string().trim().max(500).optional().default(''),
  dischargePatient: z.boolean().optional().default(false),
});

export const respondAlternativeSchema = z.object({
  notes: z.string().max(10000).optional().default(''),
  clinicalNotes: z.string().trim().max(500).optional().default(''),
  items: z
    .array(
      z.object({
        medicineId: z.string().regex(objectIdRegex, 'Valid medicineId is required.'),
        strength: z.string().trim().max(60).optional().default(''),
        dosage: z.string().trim().min(1).max(80).default('As prescribed'),
        frequency: z.string().trim().min(1).max(80).default('As directed'),
        durationDays: z.coerce.number().int().min(1).max(365).default(5),
        quantity: z.coerce.number().int().min(1).max(1000).default(1),
        route: z
          .enum(['ORAL', 'TOPICAL', 'INJECTION', 'IV', 'IM', 'SC', 'OPHTHALMIC', 'OTIC', 'NASAL', 'INHALATION', 'RECTAL', 'OTHER'])
          .optional()
          .default('ORAL'),
        instructions: z.string().trim().max(300).optional().default(''),
      })
    )
    .min(1, 'Select at least one available alternative medicine.'),
});
