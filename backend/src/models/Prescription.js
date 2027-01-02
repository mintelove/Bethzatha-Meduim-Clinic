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
      enum: ['CLINIC_PHARMACY', 'EXTERNAL_MANUAL', 'MANUAL_DIGITAL'],
      default: 'CLINIC_PHARMACY',
    },
    workflowOption: {
      type: String,
      enum: ['OPTION_A_MANUAL', 'OPTION_B_DIGITAL'],
      default: 'OPTION_B_DIGITAL',
    },
    manualText: {
      type: String,
      default: '',
      maxlength: 10000,
    },
    workflowStatus: {
      type: String,
      enum: [
        'DRAFT',
        'PENDING_DOCTOR_APPROVAL',
        'SENT_TO_RECEPTION',
        'STOCK_CHECK_PENDING',
        'OUT_OF_STOCK',
        'AWAITING_DOCTOR_REVIEW',
        'UPDATED_PRESCRIPTION',
        'AWAITING_PAYMENT',
        'PAID',
        'DISPENSED',
        'DISCHARGED',
        'CANCELLED',
      ],
      default: 'AWAITING_PAYMENT',
    },
    approvedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    approvedAt: { type: Date, default: null },
    sentToReceptionAt: { type: Date, default: null },
    receivedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    receivedAt: { type: Date, default: null },
    originalPrescriptionId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Prescription',
      default: null,
    },
    revisionNumber: { type: Number, default: 1, min: 1 },
    supersededByPrescriptionId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Prescription',
      default: null,
    },
    isExternalPatientCopy: { type: Boolean, default: false },
    isPaperPrescription: { type: Boolean, default: false },
    stockSearchLog: {
      type: [
        {
          query: { type: String, trim: true, default: '' },
          medicineId: { type: mongoose.Schema.Types.ObjectId, ref: 'Medicine', default: null },
          medicineName: { type: String, trim: true, default: '' },
          availableQtyAtCheck: { type: Number, default: 0, min: 0 },
          sellingPriceAtCheck: { type: Number, default: 0, min: 0 },
          status: { type: String, enum: ['AVAILABLE', 'OUT_OF_STOCK'], default: 'AVAILABLE' },
          checkedAt: { type: Date, default: Date.now },
        },
      ],
      default: [],
    },
    selectedMedicines: {
      type: [
        {
          medicineId: { type: mongoose.Schema.Types.ObjectId, ref: 'Medicine', default: null },
          medicineName: { type: String, trim: true, default: '' },
          strength: { type: String, trim: true, default: '' },
          requestedQty: { type: Number, default: 1, min: 1 },
          availableQtyAtCheck: { type: Number, default: 0, min: 0 },
          sellingPriceAtCheck: { type: Number, default: 0, min: 0 },
          dosage: { type: String, trim: true, default: '' },
          frequency: { type: String, trim: true, default: '' },
          durationDays: { type: Number, default: 1, min: 1 },
          instructions: { type: String, trim: true, default: '' },
          source: { type: String, enum: ['PHARMACY_SEARCH'], default: 'PHARMACY_SEARCH' },
          checkedAt: { type: Date, default: Date.now },
        },
      ],
      default: [],
    },
    manualEntries: {
      type: [
        {
          medicineName: { type: String, trim: true, default: '' },
          dosage: { type: String, trim: true, default: '' },
          frequency: { type: String, trim: true, default: '' },
          duration: { type: String, trim: true, default: '' },
          instructions: { type: String, trim: true, default: '' },
          source: { type: String, enum: ['MANUAL_TEXT'], default: 'MANUAL_TEXT' },
        },
      ],
      default: [],
    },
    medicineProcessingMode: {
      type: String,
      enum: ['DIRECT_PAYMENT', 'POS_MATCH_REQUIRED', 'MIXED'],
      default: 'POS_MATCH_REQUIRED',
    },
    linkedPosSaleInvoiceId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Invoice',
      default: null,
    },
    linkedPosSaleInvoiceNumber: { type: String, trim: true, default: '' },
    linkedPosReceiptNumber: { type: String, trim: true, default: '' },
    stockCheck: {
      type: {
        checkedAt: { type: Date, default: null },
        checkedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
        checkedByName: { type: String, trim: true, default: '' },
        allAvailable: { type: Boolean, default: null },
        items: {
          type: [
            {
              lineId: { type: String, default: '' },
              medicineName: { type: String, trim: true, default: '' },
              matchedMedicineId: { type: mongoose.Schema.Types.ObjectId, ref: 'Medicine', default: null },
              matchedMedicineName: { type: String, trim: true, default: '' },
              requestedQty: { type: Number, default: 1, min: 1 },
              availableQty: { type: Number, default: 0, min: 0 },
              unitPrice: { type: Number, default: 0, min: 0 },
              dosage: { type: String, trim: true, default: '' },
              frequency: { type: String, trim: true, default: '' },
              durationDays: { type: Number, default: 1, min: 1 },
              route: { type: String, trim: true, default: 'ORAL' },
              instructions: { type: String, trim: true, default: '' },
              status: { type: String, enum: ['AVAILABLE', 'UNAVAILABLE'], default: 'AVAILABLE' },
              source: {
                type: String,
                enum: ['PHARMACY_SEARCH', 'MANUAL_TEXT_MATCHED'],
                default: 'MANUAL_TEXT_MATCHED',
              },
              matchedAt: { type: Date, default: null },
              note: { type: String, trim: true, default: '' },
            },
          ],
          default: [],
        },
      },
      default: null,
    },
    outOfStockAlert: {
      type: {
        flaggedAt: { type: Date, default: null },
        flaggedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
        flaggedByName: { type: String, trim: true, default: '' },
        unavailableMedicines: { type: [String], default: [] },
        message: { type: String, trim: true, default: '' },
        doctorReviewedAt: { type: Date, default: null },
        doctorAction: {
          type: String,
          enum: ['ALTERNATIVE_SELECTED', 'MANUAL_EXTERNAL', null],
          default: null,
        },
      },
      default: null,
    },
    dischargedAt: { type: Date, default: null },
    dischargedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    history: {
      type: [
        {
          action: { type: String, trim: true, required: true },
          status: { type: String, trim: true, default: '' },
          actorId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
          actorName: { type: String, trim: true, default: '' },
          actorRole: { type: String, trim: true, default: '' },
          timestamp: { type: Date, default: Date.now },
          note: { type: String, trim: true, maxlength: 1000, default: '' },
          meta: { type: mongoose.Schema.Types.Mixed, default: {} },
        },
      ],
      default: [],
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
prescriptionSchema.index({ workflowOption: 1, workflowStatus: 1, issuedAt: -1 });
prescriptionSchema.index({ originalPrescriptionId: 1 });

const Prescription = mongoose.model('Prescription', prescriptionSchema);
export default Prescription;
