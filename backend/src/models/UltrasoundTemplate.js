import mongoose from 'mongoose';

const ACCENT_COLORS = ['cyan', 'teal', 'violet', 'blue', 'emerald', 'amber', 'rose', 'indigo'];

const templateSectionSchema = new mongoose.Schema(
  {
    key: { type: String, required: true, trim: true, maxlength: 80 },
    title: { type: String, required: true, trim: true, maxlength: 120 },
    placeholder: {
      type: String,
      trim: true,
      maxlength: 500,
      default: 'Enter finding — describe appearance, echogenicity, borders, and abnormalities',
    },
    accentColor: {
      type: String,
      enum: ACCENT_COLORS,
      default: 'cyan',
    },
    required: { type: Boolean, default: false },
    sortOrder: { type: Number, default: 0 },
  },
  { _id: false }
);

const templateMeasurementSchema = new mongoose.Schema(
  {
    key: { type: String, required: true, trim: true, maxlength: 80 },
    label: { type: String, required: true, trim: true, maxlength: 120 },
    unit: { type: String, trim: true, maxlength: 32, default: '' },
    placeholder: { type: String, trim: true, maxlength: 120, default: 'Enter measurement' },
    referenceNote: { type: String, trim: true, maxlength: 160, default: '' },
    required: { type: Boolean, default: false },
    sortOrder: { type: Number, default: 0 },
  },
  { _id: false }
);

const ultrasoundTemplateSchema = new mongoose.Schema(
  {
    code: {
      type: String,
      required: true,
      trim: true,
      uppercase: true,
      maxlength: 64,
    },
    name: { type: String, required: true, trim: true, maxlength: 160 },
    examinationType: { type: String, required: true, trim: true, maxlength: 160 },
    reportTitle: { type: String, required: true, trim: true, maxlength: 180 },
    accentColor: {
      type: String,
      enum: ACCENT_COLORS,
      default: 'cyan',
    },
    description: { type: String, trim: true, maxlength: 500, default: '' },
    indicationPlaceholder: {
      type: String,
      trim: true,
      maxlength: 500,
      default: 'Enter clinical indication / presenting symptoms',
    },
    techniquePlaceholder: {
      type: String,
      trim: true,
      maxlength: 1000,
      default: 'Enter examination technique, transducer frequency, and patient preparation/positioning',
    },
    sections: {
      type: [templateSectionSchema],
      default: [],
    },
    measurements: {
      type: [templateMeasurementSchema],
      default: [],
    },
    impressionPlaceholder: {
      type: String,
      trim: true,
      maxlength: 500,
      default: 'Enter concise sonographic impression / conclusion',
    },
    recommendationsPlaceholder: {
      type: String,
      trim: true,
      maxlength: 500,
      default: 'Enter follow-up recommendations or clinical correlation',
    },
    isDefaultForType: { type: Boolean, default: true },
    isActive: { type: Boolean, default: true, index: true },
    version: { type: Number, default: 1, min: 1 },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    updatedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
  },
  { timestamps: true }
);

ultrasoundTemplateSchema.index({ code: 1 }, { unique: true });
ultrasoundTemplateSchema.index({ examinationType: 1, isActive: 1 });

const UltrasoundTemplate = mongoose.model('UltrasoundTemplate', ultrasoundTemplateSchema);
export default UltrasoundTemplate;
