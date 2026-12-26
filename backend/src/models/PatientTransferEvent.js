import mongoose from 'mongoose';
import { ALL_ROLES, VISIT_PRIORITIES } from '../config/constants.js';

export const TRANSFER_DEPARTMENTS = Object.freeze([
  'RECEPTION',
  'OPD',
  'INPATIENT',
  'LABORATORY',
  'RADIOLOGY',
  'ULTRASOUND',
  'PHARMACY',
  'APPOINTMENT',
  'SYSTEM',
]);

export const TRANSFER_WORKFLOW_STATUSES = Object.freeze([
  'NEW_ARRIVAL',
  'WAITING',
  'PENDING_PAYMENT',
  'PAID',
  'IN_PROGRESS',
  'RESULTS_READY',
  'COMPLETED',
  'URGENT',
]);

const patientTransferEventSchema = new mongoose.Schema(
  {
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
    fromDepartment: {
      type: String,
      enum: TRANSFER_DEPARTMENTS,
      required: true,
    },
    toDepartment: {
      type: String,
      enum: ['RECEPTION', 'OPD', 'INPATIENT', 'LABORATORY', 'RADIOLOGY', 'ULTRASOUND', 'PHARMACY'],
      required: true,
    },
    toRole: {
      type: String,
      enum: ALL_ROLES,
      required: true,
    },
    fromUserId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    toUserId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    reason: {
      type: String,
      required: true,
      trim: true,
      maxlength: 300,
    },
    workflowStatus: {
      type: String,
      enum: TRANSFER_WORKFLOW_STATUSES,
      default: 'NEW_ARRIVAL',
    },
    priority: {
      type: String,
      enum: VISIT_PRIORITIES,
      default: 'NORMAL',
    },
    targetRoute: {
      type: String,
      trim: true,
      default: '',
    },
    entityType: {
      type: String,
      trim: true,
      default: 'PatientVisit',
    },
    entityId: {
      type: String,
      trim: true,
      default: '',
    },
    requestId: {
      type: String,
      trim: true,
      default: '',
    },
    recipientMode: {
      type: String,
      enum: [
        'RETURN_TO_SENDER',
        'ALL_OPD',
        'ALL_LAB',
        'ALL_RADIOLOGY',
        'ALL_RECEPTION',
        'DEFAULT_ADMIN',
        'SPECIFIC_USER',
        'SELECTED',
      ],
      default: 'SPECIFIC_USER',
    },
    originalSenderUserId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    originalRequestingOpdId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    routingStatus: {
      type: String,
      enum: ['SENT', 'RECEIVED', 'RETURNED', 'ACKNOWLEDGED', 'BROADCAST'],
      default: 'SENT',
    },
    returnedAt: {
      type: Date,
      default: null,
    },
    dedupeKey: {
      type: String,
      trim: true,
      default: null,
    },
    metadata: {
      type: mongoose.Schema.Types.Mixed,
      default: {},
    },
    isNewArrival: {
      type: Boolean,
      default: true,
    },
    acknowledgedAt: {
      type: Date,
      default: null,
    },
    acknowledgedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    transferredAt: {
      type: Date,
      default: Date.now,
    },
  },
  { timestamps: true }
);

patientTransferEventSchema.index({ toRole: 1, isNewArrival: 1, transferredAt: -1 });
patientTransferEventSchema.index({ toUserId: 1, isNewArrival: 1, transferredAt: -1 });
patientTransferEventSchema.index({ visitId: 1, transferredAt: -1 });
patientTransferEventSchema.index({ dedupeKey: 1, createdAt: -1 });

const PatientTransferEvent = mongoose.model('PatientTransferEvent', patientTransferEventSchema);
export default PatientTransferEvent;
