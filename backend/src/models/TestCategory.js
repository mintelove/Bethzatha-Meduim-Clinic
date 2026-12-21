import mongoose from 'mongoose';

const testCategorySchema = new mongoose.Schema(
  {
    code: { type: String, required: true, trim: true, uppercase: true },
    nameEn: { type: String, required: true, trim: true },
    nameAm: { type: String, trim: true, default: '' },
    departmentType: {
      type: String,
      enum: ['LABORATORY', 'RADIOLOGY'],
      default: 'LABORATORY',
    },
    description: { type: String, trim: true, default: '' },
    sortOrder: { type: Number, default: 100 },
    accentColor: { type: String, trim: true, default: 'teal' },
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true }
);

testCategorySchema.index({ code: 1 }, { unique: true });
testCategorySchema.index({ isActive: 1 });

const TestCategory = mongoose.model('TestCategory', testCategorySchema);
export default TestCategory;
