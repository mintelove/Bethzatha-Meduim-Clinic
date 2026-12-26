import mongoose from 'mongoose';

const prescriptionSchema = new mongoose.Schema(
  {
    prescriptionNumber: { type: String, required: true, trim: true },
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
    consultationId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Consultation',
      default: null,
    },
    admissionId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Admission',
      default: null,
    },
    doctorId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    sourceType: {
      type: String,
      enum: ['DIGITAL', 'MANUAL'],
      default: 'DIGITAL',
    },
    prescriptionMethod: {
      type: String,
      enum: ['CLINIC_PHARMACY', 'EXTERNAL_MANUAL'],
      default: 'CLINIC_PHARMACY',
    },
    prescriptionStatus: {
      type: String,
      enum: ['DRAFT', 'SUBMITTED'],
      default: 'SUBMITTED',
    },
    draftItems: {
      type: [mongoose.Schema.Types.Mixed],
      default: [],
    },
    idempotencyKey: {
      type: String,
      trim: true,
      default: '',
    },
    prescribingDoctorName: {
      type: String,
      trim: true,
      maxlength: 140,
      default: '',
    },
    enteredBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    manualPrescriptionDate: {
      type: Date,
      default: null,
    },
    invoiceId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Invoice',
      default: null,
    },
    clinicalNotes: { type: String, trim: true, maxlength: 500, default: '' },
    paymentStatus: {
      type: String,
      enum: ['UNPAID', 'PAID', 'EXTERNAL_PHARMACY'],
      default: 'UNPAID',
    },
    dispenseStatus: {
      type: String,
      enum: ['PENDING', 'PARTIALLY_DISPENSED', 'DISPENSED', 'CANCELLED'],
      default: 'PENDING',
    },
    issuedAt: { type: Date, default: Date.now },
    dispensedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    dispensedAt: { type: Date, default: null },
    dispenseIdempotencyKeys: {
      type: [String],
      default: [],
    },
  },
  { timestamps: true }
);

prescriptionSchema.index({ prescriptionNumber: 1 }, { unique: true });
prescriptionSchema.index({ visitId: 1, issuedAt: -1 });
prescriptionSchema.index({ patientId: 1, issuedAt: -1 });
prescriptionSchema.index({ paymentStatus: 1, dispenseStatus: 1 });
prescriptionSchema.index({ sourceType: 1, issuedAt: -1 });

const Prescription = mongoose.model('Prescription', prescriptionSchema);
export default Prescription;
