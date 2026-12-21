import mongoose from 'mongoose';

const medicineSchema = new mongoose.Schema(
  {
    sku: { type: String, required: true, trim: true, uppercase: true },
    medicineName: { type: String, trim: true, default: '' },
    genericName: { type: String, required: true, trim: true },
    genericNameAm: { type: String, trim: true, default: '' },
    brandName: { type: String, trim: true, default: '' },
    manufacturer: { type: String, trim: true, default: '' },
    category: { type: String, trim: true, default: 'General' },
    dosageForm: {
      type: String,
      enum: ['TABLET', 'CAPSULE', 'SYRUP', 'INJECTION', 'CREAM', 'DROPS', 'INHALER', 'OTHER'],
      default: 'TABLET',
    },
    strength: { type: String, trim: true, default: '' },
    unit: {
      type: String,
      enum: ['TAB', 'CAP', 'BOTTLE', 'VIAL', 'TUBE', 'BOX', 'PACK', 'UNIT'],
      default: 'TAB',
    },
    sellingPrice: { type: Number, required: true, default: 300, min: 0 },
    purchasePrice: { type: Number, default: 200, min: 0 },
    reorderLevel: { type: Number, default: 20, min: 0 },
    description: { type: String, trim: true, maxlength: 400, default: '' },
    categoryId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'MedicineCategory',
      default: null,
    },
    requiresPrescription: { type: Boolean, default: true },
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true }
);

medicineSchema.index({ sku: 1 }, { unique: true });
medicineSchema.index({ genericName: 1, category: 1 });
medicineSchema.index({ isActive: 1 });

const Medicine = mongoose.model('Medicine', medicineSchema);
export default Medicine;
