import mongoose from 'mongoose';

const revisionSchema = new mongoose.Schema(
  {
    version: { type: Number, required: true },
    snapshot: { type: mongoose.Schema.Types.Mixed, required: true },
    amendedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    amendedAt: { type: Date, default: Date.now },
    reason: { type: String, required: true, trim: true, maxlength: 300 },
  },
  { _id: false }
);

const consultationSchema = new mongoose.Schema(
  {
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
    doctorId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    chiefComplaint: { type: String, trim: true, maxlength: 1000, default: '' },
    historyOfPresentIllness: { type: String, trim: true, maxlength: 3000, default: '' },
    relevantMedicalHistory: { type: String, trim: true, maxlength: 2000, default: '' },
    physicalExamination: { type: String, trim: true, maxlength: 3000, default: '' },
    clinicalFindings: { type: String, trim: true, maxlength: 3000, default: '' },
    assessment: { type: String, trim: true, maxlength: 2000, default: '' },
    treatmentPlan: { type: String, trim: true, maxlength: 3000, default: '' },
    followUpInstructions: { type: String, trim: true, maxlength: 1500, default: '' },
    followUpDate: { type: Date, default: null },
    clinicalStatus: {
      type: String,
      enum: ['DRAFT', 'FINALIZED'],
      default: 'DRAFT',
    },
    version: { type: Number, default: 1, min: 1 },
    finalizedAt: { type: Date, default: null },
    revisionHistory: {
      type: [revisionSchema],
      default: [],
    },
  },
  { timestamps: true }
);

consultationSchema.index({ visitId: 1 }, { unique: true });
consultationSchema.index({ patientId: 1, createdAt: -1 });
consultationSchema.index({ doctorId: 1, createdAt: -1 });

const Consultation = mongoose.model('Consultation', consultationSchema);
export default Consultation;
