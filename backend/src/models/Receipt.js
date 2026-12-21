import mongoose from 'mongoose';

const receiptSchema = new mongoose.Schema(
  {
    receiptNumber: { type: String, required: true, trim: true },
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
    patientId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Patient',
      default: null,
    },
    issuedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    issuedAt: { type: Date, default: Date.now },
    snapshotData: {
      type: mongoose.Schema.Types.Mixed,
      required: true,
    },
    reprintCount: { type: Number, default: 0 },
    lastReprintedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

receiptSchema.index({ receiptNumber: 1 }, { unique: true });
receiptSchema.index({ paymentId: 1 }, { unique: true });
receiptSchema.index({ patientId: 1, issuedAt: -1 });

const Receipt = mongoose.model('Receipt', receiptSchema);
export default Receipt;
