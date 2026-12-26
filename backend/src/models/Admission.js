import mongoose from 'mongoose';
import {
  ADMISSION_PAYMENT_STATUSES,
  ADMISSION_STATUSES,
} from '../config/constants.js';

const extensionHistorySchema = new mongoose.Schema(
  {
    previousExpectedDischargeAt: { type: Date, required: true },
    newExpectedDischargeAt: { type: Date, required: true },
    previousBillableDays: { type: Number, required: true, min: 1 },
    newBillableDays: { type: Number, required: true, min: 1 },
    additionalDays: { type: Number, required: true, min: 0 },
    additionalFee: { type: Number, required: true, min: 0 },
    newTotalFee: { type: Number, required: true, min: 0 },
    reason: { type: String, trim: true, maxlength: 400, default: '' },
    extendedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    extendedAt: { type: Date, default: Date.now },
  },
  { _id: true }
);

const rateCorrectionSchema = new mongoose.Schema(
  {
    previousDailyRate: { type: Number, required: true, min: 0 },
    newDailyRate: { type: Number, required: true, min: 0 },
    previousTotalFee: { type: Number, required: true, min: 0 },
    newTotalFee: { type: Number, required: true, min: 0 },
    reason: { type: String, required: true, trim: true, maxlength: 400 },
    adjustedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    adjustedAt: { type: Date, default: Date.now },
  },
  { _id: true }
);

const admissionStatusHistorySchema = new mongoose.Schema(
  {
    status: {
      type: String,
      enum: Object.values(ADMISSION_STATUSES),
      required: true,
    },
    paymentStatus: {
      type: String,
      enum: Object.values(ADMISSION_PAYMENT_STATUSES),
      required: true,
    },
    changedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    changedAt: { type: Date, default: Date.now },
    note: { type: String, trim: true, maxlength: 400, default: '' },
  },
  { _id: false }
);

const admissionSchema = new mongoose.Schema(
  {
    admissionNumber: {
      type: String,
      required: true,
      trim: true,
      uppercase: true,
    },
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
    roomId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'ClinicRoom',
      required: true,
    },
    bedId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'ClinicBed',
      required: true,
    },
    roomNumberSnapshot: { type: String, required: true, trim: true },
    roomNameSnapshot: { type: String, trim: true, default: '' },
    bedNumberSnapshot: { type: String, required: true, trim: true },
    bedCodeSnapshot: { type: String, required: true, trim: true },
    admittingDoctorId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    admittedAt: {
      type: Date,
      required: true,
    },
    expectedDischargeAt: {
      type: Date,
      required: true,
    },
    actualDischargeAt: {
      type: Date,
      default: null,
    },
    durationPreset: {
      type: String,
      enum: ['1_DAY', '2_DAYS', '3_DAYS', '4_DAYS', '5_DAYS', 'CUSTOM'],
      default: '1_DAY',
    },
    billableDays: {
      type: Number,
      required: true,
      min: 1,
    },
    lateDischargeDays: {
      type: Number,
      default: 0,
      min: 0,
    },
    lateGraceMinutesSnapshot: {
      type: Number,
      default: 60,
      min: 0,
    },
    dailyRateSnapshot: {
      type: Number,
      required: true,
      min: 0,
    },
    currencySnapshot: {
      type: String,
      default: 'ETB',
      trim: true,
    },
    totalAdmissionFee: {
      type: Number,
      required: true,
      min: 0,
    },
    amountPaid: {
      type: Number,
      default: 0,
      min: 0,
    },
    remainingBalance: {
      type: Number,
      required: true,
      min: 0,
    },
    admissionStatus: {
      type: String,
      enum: Object.values(ADMISSION_STATUSES),
      default: ADMISSION_STATUSES.ADMITTED,
    },
    paymentStatus: {
      type: String,
      enum: Object.values(ADMISSION_PAYMENT_STATUSES),
      default: ADMISSION_PAYMENT_STATUSES.PENDING,
    },
    invoiceId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Invoice',
      default: null,
    },
    reasonForAdmission: {
      type: String,
      required: true,
      trim: true,
      maxlength: 600,
    },
    admissionNotes: {
      type: String,
      trim: true,
      maxlength: 1200,
      default: '',
    },
    dischargeNotes: {
      type: String,
      trim: true,
      maxlength: 1200,
      default: '',
    },
    sentForPaymentAt: {
      type: Date,
      default: null,
    },
    sentForPaymentBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    dischargedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    adminOverrideDischarge: {
      overridden: { type: Boolean, default: false },
      reason: { type: String, trim: true, maxlength: 400, default: '' },
      overriddenBy: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
        default: null,
      },
      overriddenAt: { type: Date, default: null },
    },
    extensionHistory: {
      type: [extensionHistorySchema],
      default: [],
    },
    rateCorrectionHistory: {
      type: [rateCorrectionSchema],
      default: [],
    },
    statusHistory: {
      type: [admissionStatusHistorySchema],
      default: [],
    },
  },
  { timestamps: true }
);

admissionSchema.index({ admissionNumber: 1 }, { unique: true });
admissionSchema.index({ patientId: 1, createdAt: -1 });
admissionSchema.index({ visitId: 1, createdAt: -1 });
admissionSchema.index({ bedId: 1, admissionStatus: 1 });
admissionSchema.index({ admissionStatus: 1, paymentStatus: 1, expectedDischargeAt: 1 });
admissionSchema.index({ invoiceId: 1 });

const Admission = mongoose.model('Admission', admissionSchema);
export default Admission;
