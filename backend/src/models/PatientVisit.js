import mongoose from 'mongoose';
import {
  ALL_VISIT_STATUSES,
  DEPARTMENTS,
  QUEUE_STATUSES,
  VISIT_PRIORITIES,
  VISIT_STATUSES,
  VISIT_TYPES,
} from '../config/constants.js';

const statusHistorySchema = new mongoose.Schema(
  {
    status: { type: String, enum: ALL_VISIT_STATUSES, required: true },
    changedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    changedAt: { type: Date, default: Date.now },
    note: { type: String, default: '' },
  },
  { _id: false }
);

const patientVisitSchema = new mongoose.Schema(
  {
    visitNumber: {
      type: String,
      required: true,
      trim: true,
    },
    patientId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Patient',
      required: true,
    },
    visitDateBucket: {
      type: String,
      required: true,
    },
    tokenNumber: {
      type: Number,
      required: true,
      min: 1,
    },
    visitType: {
      type: String,
      enum: VISIT_TYPES,
      default: 'NEW',
    },
    priority: {
      type: String,
      enum: VISIT_PRIORITIES,
      default: 'NORMAL',
    },
    assignedDepartment: {
      type: String,
      enum: DEPARTMENTS,
      default: 'OPD',
    },
    assignedDoctorId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    recipientMode: {
      type: String,
      enum: ['ALL_OPD', 'SPECIFIC_USER', 'DEFAULT_ADMIN', 'RETURN_TO_SENDER', 'ALL_RECEPTION'],
      default: 'ALL_OPD',
    },
    originalSenderUserId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    chiefComplaint: {
      type: String,
      trim: true,
      maxlength: 300,
      default: '',
    },
    status: {
      type: String,
      enum: ALL_VISIT_STATUSES,
      default: VISIT_STATUSES.OPD_WAITING,
    },
    queueStatus: {
      type: String,
      enum: Object.values(QUEUE_STATUSES),
      default: QUEUE_STATUSES.ACTIVE,
    },
    expiredAt: {
      type: Date,
      default: null,
    },
    expirationReason: {
      type: String,
      trim: true,
      default: '',
    },
    registeredBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    statusHistory: {
      type: [statusHistorySchema],
      default: [],
    },
    completedAt: {
      type: Date,
      default: null,
    },
  },
  { timestamps: true }
);

patientVisitSchema.index({ visitNumber: 1 }, { unique: true });
patientVisitSchema.index({ visitDateBucket: 1, tokenNumber: 1 }, { unique: true });
patientVisitSchema.index({ patientId: 1, createdAt: -1 });
patientVisitSchema.index({ status: 1, visitDateBucket: 1 });
patientVisitSchema.index({ queueStatus: 1, visitDateBucket: 1 });
patientVisitSchema.index({ assignedDoctorId: 1, status: 1 });

const PatientVisit = mongoose.model('PatientVisit', patientVisitSchema);
export default PatientVisit;
