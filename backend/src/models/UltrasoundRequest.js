import mongoose from 'mongoose';

const ultrasoundStatusHistorySchema = new mongoose.Schema(
  {
    status: { type: String, required: true },
    examinationStatus: { type: String, default: '' },
    paymentStatus: { type: String, default: '' },
    changedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    changedAt: { type: Date, default: Date.now },
    note: { type: String, trim: true, maxlength: 300, default: '' },
  },
  { _id: false }
);

const ultrasoundRequestSchema = new mongoose.Schema(
  {
    requestNumber: { type: String, required: true, trim: true, uppercase: true },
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
    consultationId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Consultation',
      default: null,
    },
    requestedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    originalSenderUserId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    recipientMode: {
      type: String,
      enum: ['ALL_RADIOLOGY', 'ALL_LAB', 'SPECIFIC_USER', 'DEFAULT_ADMIN'],
      default: 'DEFAULT_ADMIN',
    },
    assignedRecipientUserId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    returnedToSenderAt: {
      type: Date,
      default: null,
    },
    examinationType: { type: String, required: true, trim: true, maxlength: 160 },
    clinicalIndication: { type: String, trim: true, maxlength: 800, default: '' },
    priority: {
      type: String,
      enum: ['ROUTINE', 'URGENT', 'STAT'],
      default: 'ROUTINE',
    },
    feeAmount: { type: Number, default: 500, min: 0 },
    invoiceId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Invoice',
      default: null,
    },
    idempotencyKey: { type: String, trim: true },
    paymentStatus: {
      type: String,
      enum: ['AWAITING_PAYMENT', 'UNPAID', 'PAID', 'WAIVED'],
      default: 'AWAITING_PAYMENT',
    },
    examinationStatus: {
      type: String,
      enum: [
        'WAITING_FOR_PAYMENT',
        'READY_FOR_EXAMINATION',
        'EXAMINATION_IN_PROGRESS',
        'REPORT_FINALIZED',
        'CANCELLED',
      ],
      default: 'WAITING_FOR_PAYMENT',
    },
    status: {
      type: String,
      enum: [
        'REQUESTED',
        'AWAITING_PAYMENT',
        'PAID',
        'EXAMINATION_IN_PROGRESS',
        'REPORT_FINALIZED',
        'IN_PROGRESS',
        'COMPLETED',
        'CANCELLED',
      ],
      default: 'AWAITING_PAYMENT',
    },
    paidAt: { type: Date, default: null },
    performedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    ultrasoundReportId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'UltrasoundReport',
      default: null,
    },
    completedAt: { type: Date, default: null },
    cancelledAt: { type: Date, default: null },
    cancelledBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    cancelReason: { type: String, trim: true, maxlength: 300, default: '' },
    statusHistory: {
      type: [ultrasoundStatusHistorySchema],
      default: [],
    },
  },
  { timestamps: true }
);

ultrasoundRequestSchema.index({ requestNumber: 1 }, { unique: true });
ultrasoundRequestSchema.index(
  { idempotencyKey: 1 },
  {
    unique: true,
    partialFilterExpression: { idempotencyKey: { $type: 'string' } },
  }
);
ultrasoundRequestSchema.index({ visitId: 1, createdAt: -1 });
ultrasoundRequestSchema.index({ patientId: 1, createdAt: -1 });
ultrasoundRequestSchema.index({ paymentStatus: 1, status: 1, createdAt: -1 });

const UltrasoundRequest = mongoose.model('UltrasoundRequest', ultrasoundRequestSchema);
export default UltrasoundRequest;
