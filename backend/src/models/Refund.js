import mongoose from 'mongoose';

const refundSchema = new mongoose.Schema(
  {
    refundNumber: { type: String, required: true, trim: true },
    paymentId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Payment',
      required: true,
    },
    invoiceId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Invoice',
      required: true,
    },
    amount: { type: Number, required: true, min: 0.01 },
    reason: { type: String, required: true, trim: true, maxlength: 300 },
    approvedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    processedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    status: {
      type: String,
      enum: ['COMPLETED'],
      default: 'COMPLETED',
    },
    processedAt: { type: Date, default: Date.now },
    idempotencyKey: { type: String, required: true, trim: true },
  },
  { timestamps: true }
);

refundSchema.index({ refundNumber: 1 }, { unique: true });
refundSchema.index({ idempotencyKey: 1 }, { unique: true });
refundSchema.index({ paymentId: 1 });
refundSchema.index({ invoiceId: 1 });

const Refund = mongoose.model('Refund', refundSchema);
export default Refund;
