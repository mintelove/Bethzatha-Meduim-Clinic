import mongoose from 'mongoose';

const purchaseItemSchema = new mongoose.Schema(
  {
    medicineId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Medicine',
      required: true,
    },
    medicineNameSnapshot: { type: String, required: true, trim: true },
    batchId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'InventoryBatch',
      required: true,
    },
    batchNumber: { type: String, required: true, trim: true },
    quantity: { type: Number, required: true, min: 1 },
    purchaseCost: { type: Number, required: true, min: 0 },
    sellingPrice: { type: Number, required: true, min: 0 },
    lineTotalCost: { type: Number, required: true, min: 0 },
    manufactureDate: { type: Date, default: null },
    expiryDate: { type: Date, required: true },
  },
  { _id: true }
);

const purchaseSchema = new mongoose.Schema(
  {
    purchaseNumber: { type: String, required: true, trim: true, uppercase: true },
    supplierId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Supplier',
      required: true,
    },
    purchaseDate: { type: Date, required: true, default: Date.now },
    receivedDate: { type: Date, required: true, default: Date.now },
    receivedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    supplierInvoiceRef: { type: String, trim: true, maxlength: 80, default: '' },
    notes: { type: String, trim: true, maxlength: 500, default: '' },
    totalCost: { type: Number, required: true, min: 0 },
    items: {
      type: [purchaseItemSchema],
      validate: [(v) => Array.isArray(v) && v.length > 0, 'At least one purchase item is required.'],
    },
  },
  { timestamps: true }
);

purchaseSchema.index({ purchaseNumber: 1 }, { unique: true });
purchaseSchema.index({ supplierId: 1, purchaseDate: -1 });
purchaseSchema.index({ receivedDate: -1 });

const Purchase = mongoose.model('Purchase', purchaseSchema);
export default Purchase;
