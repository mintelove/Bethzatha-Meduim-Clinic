import mongoose from 'mongoose';

const laboratoryRequestSchema = new mongoose.Schema(
  {
    requestNumber: { type: String, required: true, trim: true },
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
    orderedByDoctorId: {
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
      enum: ['ALL_LAB', 'ALL_RADIOLOGY', 'SPECIFIC_USER', 'DEFAULT_ADMIN', 'SELECTED'],
      default: 'ALL_LAB',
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
    invoiceId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Invoice',
      default: null,
    },
    priority: {
      type: String,
      enum: ['ROUTINE', 'URGENT', 'STAT'],
      default: 'ROUTINE',
    },
    clinicalNotes: { type: String, trim: true, maxlength: 500, default: '' },
    paymentStatus: {
      type: String,
      enum: ['UNPAID', 'PARTIALLY_PAID', 'PAID', 'WAIVED'],
      default: 'UNPAID',
    },
    workflowStatus: {
      type: String,
      enum: [
        'REQUESTED',
        'PAYMENT_CONFIRMED',
        'SAMPLE_COLLECTED',
        'IN_TESTING',
        'RESULTS_READY',
        'CANCELLED',
      ],
      default: 'REQUESTED',
    },
    sampleNumber: { type: String, trim: true, default: null },
    sampleType: { type: String, trim: true, default: '' },
    sampleNotes: { type: String, trim: true, maxlength: 300, default: '' },
    sampleCollectedAt: { type: Date, default: null },
    sampleCollectedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    testingStartedAt: { type: Date, default: null },
    completedAt: { type: Date, default: null },
    reportRecipientMode: {
      type: String,
      enum: ['ALL', 'SELECTED', 'RETURN_TO_SENDER', 'ALL_OPD', 'DEFAULT_ADMIN', 'SPECIFIC_USER'],
      default: 'ALL',
    },
    deliveredToDoctorIds: {
      type: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }],
      default: [],
    },
    reportDeliveries: {
      type: [
        {
          doctorId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
          doctorName: { type: String, trim: true, default: '' },
          deliveredAt: { type: Date, default: Date.now },
          notificationId: { type: mongoose.Schema.Types.ObjectId, ref: 'Notification', default: null },
          deliveryStatus: {
            type: String,
            enum: ['DELIVERED', 'FAILED'],
            default: 'DELIVERED',
          },
          errorMessage: { type: String, trim: true, default: '' },
        },
      ],
      default: [],
    },
    deliverySummaryText: { type: String, trim: true, default: '' },
  },
  { timestamps: true }
);

laboratoryRequestSchema.index({ requestNumber: 1 }, { unique: true });
laboratoryRequestSchema.index({ visitId: 1, createdAt: -1 });
laboratoryRequestSchema.index({ patientId: 1, createdAt: -1 });
laboratoryRequestSchema.index({ workflowStatus: 1, paymentStatus: 1, createdAt: -1 });

const LaboratoryRequest = mongoose.model('LaboratoryRequest', laboratoryRequestSchema);
export default LaboratoryRequest;
