import mongoose from 'mongoose';

const sexAgeRangeSchema = new mongoose.Schema(
  {
    sex: { type: String, enum: ['MALE', 'FEMALE', 'BOTH', 'ANY'], default: 'ANY' },
    ageGroup: { type: String, enum: ['ALL', 'ADULT', 'CHILD', 'CUSTOM'], default: 'ALL' },
    minAge: { type: Number, default: null },
    maxAge: { type: Number, default: null },
    isPregnant: { type: Boolean, default: false },
    minNormal: { type: Number, default: null },
    maxNormal: { type: Number, default: null },
    criticalMin: { type: Number, default: null },
    criticalMax: { type: Number, default: null },
    qualitativeReference: { type: String, trim: true, default: '' },
    referenceRangeText: { type: String, trim: true, default: '' },
  },
  { _id: false }
);

const paramInterpretationTemplateSchema = new mongoose.Schema(
  {
    normal: { type: String, trim: true, default: '' },
    low: { type: String, trim: true, default: '' },
    high: { type: String, trim: true, default: '' },
    positive: { type: String, trim: true, default: '' },
    negative: { type: String, trim: true, default: '' },
    abnormal: { type: String, trim: true, default: '' },
    clinicalSignificance: { type: String, trim: true, default: '' },
    limitations: { type: String, trim: true, default: '' },
  },
  { _id: false }
);

const wholeTestInterpretationTemplateSchema = new mongoose.Schema(
  {
    normal: { type: String, trim: true, default: '' },
    commonAbnormal: { type: String, trim: true, default: '' },
    clinicalSignificance: { type: String, trim: true, default: '' },
    limitations: { type: String, trim: true, default: '' },
    samplePatterns: {
      type: [
        {
          label: { type: String, trim: true, default: '' },
          patternKey: { type: String, trim: true, default: '' },
          templateText: { type: String, trim: true, default: '' },
        },
      ],
      default: [],
    },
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
    qualitativeReference: { type: String, trim: true, default: '' },
    minNormal: { type: Number, default: null },
    maxNormal: { type: Number, default: null },
    criticalMin: { type: Number, default: null },
    criticalMax: { type: Number, default: null },
    sexRanges: { type: [sexAgeRangeSchema], default: [] },
    interpretationTemplates: {
      type: paramInterpretationTemplateSchema,
      default: () => ({}),
    },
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
    interpretationMode: {
      type: String,
      enum: ['WHOLE_TEST', 'PER_PARAMETER'],
      default: 'PER_PARAMETER',
    },
    wholeTestInterpretationTemplates: {
      type: wholeTestInterpretationTemplateSchema,
      default: () => ({}),
    },
    templateVersion: { type: Number, default: 1, min: 1 },
    templateHistory: {
      type: [
        {
          version: Number,
          savedAt: { type: Date, default: Date.now },
          savedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
          savedByName: { type: String, trim: true, default: '' },
          note: { type: String, trim: true, default: '' },
          interpretationMode: { type: String, enum: ['WHOLE_TEST', 'PER_PARAMETER'], default: 'PER_PARAMETER' },
          wholeTestInterpretationTemplates: { type: mongoose.Schema.Types.Mixed, default: {} },
          parameterTemplates: { type: mongoose.Schema.Types.Mixed, default: [] },
        },
      ],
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
