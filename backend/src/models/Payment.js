import mongoose from 'mongoose';

const paymentSchema = new mongoose.Schema(
  {
    paymentNumber: { type: String, required: true, trim: true },
    invoiceId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Invoice',
      required: true,
    },
    visitId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'PatientVisit',
      default: null,
    },
    patientId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Patient',
      default: null,
    },
    amount: { type: Number, required: true, min: 0.01 },
    paymentMethod: { type: String, required: true, trim: true, uppercase: true },
    externalTransactionRef: { type: String, trim: true, maxlength: 100, default: '' },
    status: {
      type: String,
      enum: ['COMPLETED', 'REVERSED'],
      default: 'COMPLETED',
    },
    collectedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    collectedAt: { type: Date, default: Date.now },
    idempotencyKey: { type: String, required: true, trim: true },
    receiptId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Receipt',
      default: null,
    },
    notes: { type: String, trim: true, maxlength: 300, default: '' },
  },
  { timestamps: true }
);

paymentSchema.index({ paymentNumber: 1 }, { unique: true });
paymentSchema.index({ idempotencyKey: 1 }, { unique: true });
paymentSchema.index({ invoiceId: 1, createdAt: -1 });
paymentSchema.index({ collectedAt: -1, status: 1 });

const Payment = mongoose.model('Payment', paymentSchema);
export default Payment;
