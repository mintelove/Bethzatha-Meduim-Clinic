import mongoose from 'mongoose';

const smsLogSchema = new mongoose.Schema(
  {
    provider: { type: String, default: 'NONE' },
    recipientPhone: { type: String, required: true, trim: true },
    eventType: {
      type: String,
      enum: ['APPOINTMENT_CONFIRMATION', 'APPOINTMENT_REMINDER', 'CLINIC_NOTIFICATION'],
      required: true,
    },
    messageBody: { type: String, required: true, maxlength: 500 },
    status: {
      type: String,
      enum: ['SENT', 'FAILED', 'SKIPPED_NO_PROVIDER'],
      required: true,
    },
    providerResponse: { type: String, default: '' },
    entityType: { type: String, default: '' },
    entityId: { type: String, default: '' },
    triggeredBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    sentAt: { type: Date, default: Date.now },
  },
  { timestamps: true }
);

smsLogSchema.index({ eventType: 1, sentAt: -1 });
smsLogSchema.index({ entityType: 1, entityId: 1 });

const SmsLog = mongoose.model('SmsLog', smsLogSchema);
export default SmsLog;
