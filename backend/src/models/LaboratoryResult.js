import mongoose from 'mongoose';

const resultParameterSchema = new mongoose.Schema(
  {
    key: { type: String, required: true, trim: true },
    label: { type: String, required: true, trim: true },
    value: { type: String, trim: true, default: '' },
    unit: { type: String, trim: true, default: '' },
    referenceRange: { type: String, trim: true, default: '' },
    flag: {
      type: String,
      enum: [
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
      ],
      default: 'PENDING',
    },
    comment: { type: String, trim: true, maxlength: 300, default: '' },
    interpretation: { type: String, trim: true, maxlength: 1500, default: '' },
  },
  { _id: false }
);

const laboratoryResultSchema = new mongoose.Schema(
  {
    labRequestId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'LaboratoryRequest',
      required: true,
    },
    labRequestItemId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'LaboratoryRequestItem',
      required: true,
    },
    visitId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'PatientVisit',
      required: true,
    },
    patientId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Patient',
      required: true,
    },
    enteredBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    lastModifiedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    verifiedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    lastSavedAt: { type: Date, default: null },
    attachments: {
      type: [
        {
          name: { type: String, trim: true },
          url: { type: String, trim: true },
          mimeType: { type: String, trim: true, default: '' },
        },
      ],
      default: [],
    },
    amendmentHistory: {
      type: [
        {
          version: Number,
          amendedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
          amendedAt: Date,
          reason: { type: String, trim: true, default: '' },
          previousParameters: { type: mongoose.Schema.Types.Mixed, default: [] },
          previousInterpretation: { type: String, default: '' },
          previousRadiologyFindings: { type: String, default: '' },
          previousImpression: { type: String, default: '' },
        },
      ],
      default: [],
    },
    parameters: {
      type: [resultParameterSchema],
      default: [],
    },
    interpretation: { type: String, trim: true, default: '' },
    structuredInterpretation: { type: mongoose.Schema.Types.Mixed, default: null },
    examinationType: { type: String, trim: true, default: '' },
    clinicalIndication: { type: String, trim: true, default: '' },
    technique: { type: String, trim: true, default: '' },
    radiologyFindings: { type: String, trim: true, default: '' },
    impression: { type: String, trim: true, default: '' },
    recommendations: { type: String, trim: true, default: '' },
    limitations: { type: String, trim: true, default: '' },
    version: { type: Number, default: 1, min: 1 },
    resultStatus: {
      type: String,
      enum: ['DRAFT', 'FINALIZED'],
      default: 'DRAFT',
    },
    finalizedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

laboratoryResultSchema.index({ labRequestItemId: 1 }, { unique: true });
laboratoryResultSchema.index({ labRequestId: 1 });
laboratoryResultSchema.index({ visitId: 1 });
laboratoryResultSchema.index({ patientId: 1, finalizedAt: -1 });

const LaboratoryResult = mongoose.model('LaboratoryResult', laboratoryResultSchema);
export default LaboratoryResult;
