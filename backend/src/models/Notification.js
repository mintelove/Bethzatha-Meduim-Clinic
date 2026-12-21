import mongoose from 'mongoose';
import { ALL_ROLES } from '../config/constants.js';

const notificationSchema = new mongoose.Schema(
  {
    recipientUserId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    recipientRole: {
      type: String,
      enum: [...ALL_ROLES, null],
      default: null,
    },
    type: {
      type: String,
      enum: ['QUEUE', 'PAYMENT', 'LAB_READY', 'PRESCRIPTION', 'LOW_STOCK', 'EXPIRY', 'APPOINTMENT', 'SYSTEM'],
      default: 'SYSTEM',
    },
    titleEn: { type: String, required: true, trim: true },
    titleAm: { type: String, trim: true, default: '' },
    messageEn: { type: String, required: true, trim: true },
    messageAm: { type: String, trim: true, default: '' },
    severity: {
      type: String,
      enum: ['INFO', 'WARNING', 'CRITICAL'],
      default: 'INFO',
    },
    entityType: { type: String, default: '' },
    entityId: { type: String, default: '' },
    relatedPatientId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Patient',
      default: null,
    },
    relatedVisitId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'PatientVisit',
      default: null,
    },
    targetRoute: { type: String, default: '' },
    sourceDepartment: { type: String, trim: true, default: '' },
    metadata: { type: mongoose.Schema.Types.Mixed, default: {} },
    dedupeKey: { type: String, trim: true, default: null },
    isRead: { type: Boolean, default: false },
    readAt: { type: Date, default: null },
  },
  { timestamps: true }
);

notificationSchema.index({ recipientUserId: 1, isRead: 1, createdAt: -1 });
notificationSchema.index({ recipientRole: 1, isRead: 1, createdAt: -1 });
notificationSchema.index({ dedupeKey: 1, createdAt: -1 });

const Notification = mongoose.model('Notification', notificationSchema);
export default Notification;
