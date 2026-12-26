import mongoose from 'mongoose';

export const DRAFT_SECTIONS = [
  'vitals',
  'consultation',
  'ultrasound',
  'investigations',
  'prescription',
  'admission',
  'allergy',
];

const consultationDraftSchema = new mongoose.Schema(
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
    consultationId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Consultation',
      default: null,
    },
    activeTab: {
      type: String,
      trim: true,
      maxlength: 40,
      default: '',
    },
    vitals: { type: mongoose.Schema.Types.Mixed, default: null },
    consultation: { type: mongoose.Schema.Types.Mixed, default: null },
    ultrasound: { type: mongoose.Schema.Types.Mixed, default: null },
    investigations: { type: mongoose.Schema.Types.Mixed, default: null },
    prescription: { type: mongoose.Schema.Types.Mixed, default: null },
    admission: { type: mongoose.Schema.Types.Mixed, default: null },
    allergy: { type: mongoose.Schema.Types.Mixed, default: null },
    sectionUpdatedAt: { type: mongoose.Schema.Types.Mixed, default: () => ({}) },
    sectionSeq: { type: mongoose.Schema.Types.Mixed, default: () => ({}) },
    lastSavedSection: { type: String, trim: true, maxlength: 40, default: '' },
    lastSavedAt: { type: Date, default: null },
    version: { type: Number, default: 1, min: 1 },
  },
  { timestamps: true, minimize: false }
);

// Strictly one draft record per (visit, doctor) — prevents duplicate drafts on concurrent saves
consultationDraftSchema.index({ visitId: 1, doctorId: 1 }, { unique: true });
consultationDraftSchema.index({ patientId: 1, updatedAt: -1 });
consultationDraftSchema.index({ doctorId: 1, updatedAt: -1 });

const ConsultationDraft = mongoose.model('ConsultationDraft', consultationDraftSchema);
export default ConsultationDraft;
