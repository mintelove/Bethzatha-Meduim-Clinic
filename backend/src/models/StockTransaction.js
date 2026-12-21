import mongoose from 'mongoose';

const stockTransactionSchema = new mongoose.Schema(
  {
    transactionNumber: { type: String, required: true, trim: true, uppercase: true },
    medicineId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Medicine',
      required: true,
    },
    batchId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'InventoryBatch',
      required: true,
    },
    transactionType: {
      type: String,
      enum: ['PURCHASE', 'DISPENSING', 'RETURN', 'ADJUSTMENT', 'EXPIRED', 'DAMAGED'],
      required: true,
    },
    previousQuantity: { type: Number, required: true, min: 0 },
    quantityChange: { type: Number, required: true },
    newQuantity: { type: Number, required: true, min: 0 },
    unitCostSnapshot: { type: Number, default: 0, min: 0 },
    sellingPriceSnapshot: { type: Number, default: 0, min: 0 },
    referenceType: {
      type: String,
      enum: ['Purchase', 'Prescription', 'WalkInSale', 'ManualAdjustment', 'ExpiryCheck', 'Return'],
      required: true,
    },
    referenceId: { type: String, trim: true, default: '' },
    referenceNumber: { type: String, trim: true, default: '' },
    responsibleUserId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    reason: { type: String, trim: true, maxlength: 300, default: '' },
    occurredAt: { type: Date, required: true, default: Date.now },
  },
  { timestamps: true }
);

stockTransactionSchema.index({ transactionNumber: 1 }, { unique: true });
stockTransactionSchema.index({ medicineId: 1, occurredAt: -1 });
stockTransactionSchema.index({ batchId: 1, occurredAt: 1 });
stockTransactionSchema.index({ transactionType: 1, occurredAt: -1 });

const StockTransaction = mongoose.model('StockTransaction', stockTransactionSchema);
export default StockTransaction;
