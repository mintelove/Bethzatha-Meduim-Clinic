import mongoose from 'mongoose';

const medicineCategorySchema = new mongoose.Schema(
  {
    code: { type: String, required: true, trim: true, uppercase: true, maxlength: 30 },
    nameEn: { type: String, required: true, trim: true, maxlength: 100 },
    nameAm: { type: String, trim: true, maxlength: 100, default: '' },
    description: { type: String, trim: true, maxlength: 300, default: '' },
    icon: { type: String, trim: true, maxlength: 40, default: 'pill' },
    color: { type: String, trim: true, maxlength: 20, default: '#168BFF' },
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true }
);

medicineCategorySchema.index({ code: 1 }, { unique: true });
medicineCategorySchema.index({ nameEn: 1 }, { unique: true });

const MedicineCategory = mongoose.model('MedicineCategory', medicineCategorySchema);
export default MedicineCategory;
