import mongoose from 'mongoose';

const attachmentSchema = new mongoose.Schema(
  {
    name: { type: String, trim: true, default: '' },
    url: { type: String, trim: true, default: '' },
    mimeType: { type: String, trim: true, default: '' },
  },
  { _id: false }
);

const structuredFindingSchema = new mongoose.Schema(
  {
    key: { type: String, trim: true, maxlength: 80, default: '' },
    title: { type: String, required: true, trim: true, maxlength: 120 },
    value: { type: String, trim: true, maxlength: 2000, default: '' },
    placeholder: { type: String, trim: true, maxlength: 500, default: '' },
    required: { type: Boolean, default: false },
    accentColor: { type: String, trim: true, maxlength: 32, default: 'cyan' },
  },
  { _id: false }
);

const measurementValueSchema = new mongoose.Schema(
  {
    key: { type: String, trim: true, maxlength: 80, default: '' },
    label: { type: String, required: true, trim: true, maxlength: 120 },
    value: { type: String, trim: true, maxlength: 120, default: '' },
    unit: { type: String, trim: true, maxlength: 32, default: '' },
    referenceNote: { type: String, trim: true, maxlength: 160, default: '' },
    required: { type: Boolean, default: false },
  },
  { _id: false }
);

const amendmentSchema = new mongoose.Schema(
  {
    version: { type: Number, required: true },
    amendedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    amendedAt: { type: Date, default: Date.now },
    reason: { type: String, required: true, trim: true },
    previousExaminationType: { type: String, trim: true, default: '' },
    previousReportMode: { type: String, trim: true, default: '' },
    previousReportTitle: { type: String, trim: true, default: '' },
    previousClinicalIndication: { type: String, trim: true, default: '' },
    previousTechnique: { type: String, trim: true, default: '' },
    previousComparison: { type: String, trim: true, default: '' },
    previousStructuredFindings: { type: [structuredFindingSchema], default: [] },
    previousMeasurements: { type: [measurementValueSchema], default: [] },
    previousFindings: { type: String, trim: true, default: '' },
    previousRichReportHtml: { type: String, default: '' },
    previousImpression: { type: String, trim: true, default: '' },
    previousRecommendations: { type: String, trim: true, default: '' },
  },
  { _id: false }
);

const ultrasoundReportSchema = new mongoose.Schema(
  {
    reportNumber: { type: String, required: true, trim: true },
    patientId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Patient',
      required: true,
    },
    visitId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'PatientVisit',
      required: true,
    },
    doctorId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    lastModifiedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    templateId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'UltrasoundTemplate',
      default: null,
    },
    ultrasoundRequestId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'UltrasoundRequest',
      default: null,
    },
    templateNameSnapshot: { type: String, trim: true, maxlength: 160, default: '' },
    templateVersionSnapshot: { type: Number, default: null },
    reportMode: {
      type: String,
      enum: ['STANDARD_TEMPLATE', 'WORD_EDITOR', 'STRUCTURED_TEMPLATE'],
      default: 'STANDARD_TEMPLATE',
    },
    standardTemplateKey: { type: String, trim: true, maxlength: 100, default: '' },
    standardTemplateCategory: { type: String, trim: true, maxlength: 80, default: '' },
    reportTitle: { type: String, trim: true, maxlength: 180, default: '' },
    examinationType: { type: String, required: true, trim: true, maxlength: 160 },
    examinationDate: { type: Date, default: Date.now },
    clinicalIndication: { type: String, trim: true, maxlength: 1000, default: '' },
    technique: { type: String, trim: true, maxlength: 2000, default: '' },
    comparison: { type: String, trim: true, maxlength: 1000, default: '' },
    structuredFindings: {
      type: [structuredFindingSchema],
      default: [],
    },
    measurements: {
      type: [measurementValueSchema],
      default: [],
    },
    findings: { type: String, trim: true, maxlength: 20000, default: '' },
    richReportHtml: { type: String, maxlength: 120000, default: '' },
    clinicianReviewedTemplate: { type: Boolean, default: false },
    impression: { type: String, trim: true, maxlength: 3000, default: '' },
    recommendations: { type: String, trim: true, maxlength: 2000, default: '' },
    attachments: {
      type: [attachmentSchema],
      default: [],
    },
    reportStatus: {
      type: String,
      enum: ['DRAFT', 'FINALIZED'],
      default: 'DRAFT',
      index: true,
    },
    finalizedAt: { type: Date, default: null },
    version: { type: Number, default: 1, min: 1 },
    amendmentHistory: {
      type: [amendmentSchema],
      default: [],
    },
  },
  { timestamps: true }
);

ultrasoundReportSchema.index({ reportNumber: 1 }, { unique: true });
ultrasoundReportSchema.index({ patientId: 1, examinationDate: -1 });
ultrasoundReportSchema.index({ visitId: 1, createdAt: -1 });
ultrasoundReportSchema.index({ doctorId: 1, createdAt: -1 });

const UltrasoundReport = mongoose.model('UltrasoundReport', ultrasoundReportSchema);
export default UltrasoundReport;
