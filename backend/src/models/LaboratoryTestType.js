import mongoose from 'mongoose';

const sexAgeRangeSchema = new mongoose.Schema(
  {
    sex: { type: String, enum: ['MALE', 'FEMALE', 'ANY'], default: 'ANY' },
    minAge: { type: Number, default: null },
    maxAge: { type: Number, default: null },
    minNormal: { type: Number, default: null },
    maxNormal: { type: Number, default: null },
    criticalMin: { type: Number, default: null },
    criticalMax: { type: Number, default: null },
    referenceRangeText: { type: String, trim: true, default: '' },
  },
  { _id: false }
);

const parameterTemplateSchema = new mongoose.Schema(
  {
    key: { type: String, required: true, trim: true },
    labelEn: { type: String, required: true, trim: true },
    labelAm: { type: String, trim: true, default: '' },
    unit: { type: String, trim: true, default: '' },
    referenceRangeText: { type: String, trim: true, default: '' },
    minNormal: { type: Number, default: null },
    maxNormal: { type: Number, default: null },
    criticalMin: { type: Number, default: null },
    criticalMax: { type: Number, default: null },
    sexRanges: { type: [sexAgeRangeSchema], default: [] },
    inputType: {
      type: String,
      enum: ['NUMBER', 'TEXT', 'SELECT'],
      default: 'TEXT',
    },
    options: { type: [String], default: [] },
  },
  { _id: false }
);

const laboratoryTestTypeSchema = new mongoose.Schema(
  {
    code: { type: String, required: true, trim: true, uppercase: true },
    categoryId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'TestCategory',
      required: true,
    },
    nameEn: { type: String, required: true, trim: true },
    nameAm: { type: String, trim: true, default: '' },
    sampleType: {
      type: String,
      enum: ['BLOOD', 'URINE', 'STOOL', 'SPUTUM', 'SWAB', 'IMAGING', 'OTHER'],
      default: 'BLOOD',
    },
    price: { type: Number, required: false, min: 0, default: null },
    turnaroundMinutes: { type: Number, default: 60 },
    description: { type: String, trim: true, default: '' },
    sortOrder: { type: Number, default: 100 },
    isPackage: { type: Boolean, default: false, index: true },
    individuallySelectable: { type: Boolean, default: true, index: true },
    parentPackageId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'LaboratoryTestType',
      default: null,
      index: true,
    },
    includedComponents: {
      type: [String],
      default: [],
    },
    parameterTemplates: {
      type: [parameterTemplateSchema],
      default: [],
    },
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true }
);

laboratoryTestTypeSchema.index({ code: 1 }, { unique: true });
laboratoryTestTypeSchema.index({ categoryId: 1, isActive: 1 });

const LaboratoryTestType = mongoose.model('LaboratoryTestType', laboratoryTestTypeSchema);
export default LaboratoryTestType;
