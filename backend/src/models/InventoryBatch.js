import mongoose from 'mongoose';

const inventoryBatchSchema = new mongoose.Schema(
  {
    medicineId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Medicine',
      required: true,
    },
    batchNumber: { type: String, required: true, trim: true },
    manufactureDate: { type: Date, default: null },
    expiryDate: { type: Date, default: null },
    initialQuantity: { type: Number, required: true, min: 1 },
    remainingQuantity: { type: Number, required: true, min: 0 },
    unitCost: { type: Number, default: null, min: 0 },
    sellingPrice: { type: Number, default: null, min: 0 },
    isVerified: { type: Boolean, default: true },
    verifiedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    verifiedAt: { type: Date, default: null },
    supplierId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Supplier',
      default: null,
    },
    purchaseId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Purchase',
      default: null,
    },
    receivedAt: { type: Date, default: Date.now },
    branch: { type: String, trim: true, maxlength: 120, default: '' },
    status: {
      type: String,
      enum: ['ACTIVE', 'UNVERIFIED', 'DEPLETED', 'EXPIRED', 'QUARANTINED'],
      default: 'ACTIVE',
    },
    sourceSystem: { type: String, trim: true, default: null },
    sourceId: { type: String, trim: true, default: null },
    sourceSupplier: { type: String, trim: true, default: '' },
    notes: { type: String, trim: true, maxlength: 500, default: '' },
  },
  { timestamps: true }
);

inventoryBatchSchema.index({ medicineId: 1, batchNumber: 1 }, { unique: true });
inventoryBatchSchema.index({ medicineId: 1, status: 1, expiryDate: 1, remainingQuantity: 1 });
inventoryBatchSchema.index({ expiryDate: 1, remainingQuantity: 1 });
inventoryBatchSchema.index({ remainingQuantity: 1, isVerified: 1, expiryDate: 1 });
inventoryBatchSchema.index(
  { sourceSystem: 1, sourceId: 1 },
  {
    unique: true,
    partialFilterExpression: {
      sourceSystem: { $type: 'string' },
      sourceId: { $type: 'string' },
    },
  }
);

const InventoryBatch = mongoose.model('InventoryBatch', inventoryBatchSchema);
export default InventoryBatch;
