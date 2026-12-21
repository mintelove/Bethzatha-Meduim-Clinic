import mongoose from 'mongoose';

const prescriptionItemSchema = new mongoose.Schema(
  {
    prescriptionId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Prescription',
      required: true,
    },
    medicineId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Medicine',
      default: null,
    },
    medicineName: { type: String, required: true, trim: true, maxlength: 140 },
    strength: { type: String, trim: true, maxlength: 60, default: '' },
    dosage: { type: String, required: true, trim: true, maxlength: 80 },
    frequency: { type: String, required: true, trim: true, maxlength: 80 },
    durationDays: { type: Number, required: true, min: 1, max: 365 },
    quantity: { type: Number, required: true, min: 1, max: 1000 },
    route: {
      type: String,
      enum: ['ORAL', 'TOPICAL', 'INJECTION', 'IV', 'IM', 'SC', 'OPHTHALMIC', 'OTIC', 'NASAL', 'INHALATION', 'RECTAL', 'OTHER'],
      default: 'ORAL',
    },
    instructions: { type: String, trim: true, maxlength: 300, default: '' },
    unitPriceSnapshot: { type: Number, default: 0, min: 0 },
    isAvailableInClinic: { type: Boolean, default: true },
    unavailableNote: { type: String, trim: true, maxlength: 300, default: '' },
    dispensedQuantity: { type: Number, default: 0, min: 0 },
    dispensedBatches: {
      type: [
        {
          batchId: { type: mongoose.Schema.Types.ObjectId, ref: 'InventoryBatch' },
          batchNumber: { type: String, trim: true },
          expiryDate: { type: Date },
          quantity: { type: Number, min: 1 },
          dispensedAt: { type: Date, default: Date.now },
        },
      ],
      default: [],
    },
    itemStatus: {
      type: String,
      enum: ['PENDING_PAYMENT', 'READY_TO_DISPENSE', 'PARTIALLY_DISPENSED', 'DISPENSED', 'OUT_OF_STOCK', 'CANCELLED'],
      default: 'PENDING_PAYMENT',
    },
  },
  { timestamps: true }
);

prescriptionItemSchema.index({ prescriptionId: 1 });
prescriptionItemSchema.index({ medicineId: 1 });

const PrescriptionItem = mongoose.model('PrescriptionItem', prescriptionItemSchema);
export default PrescriptionItem;
