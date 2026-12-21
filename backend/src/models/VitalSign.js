import mongoose from 'mongoose';

const customMeasurementSchema = new mongoose.Schema(
  {
    label: { type: String, required: true, trim: true, maxlength: 60 },
    value: { type: String, required: true, trim: true, maxlength: 60 },
    unit: { type: String, trim: true, maxlength: 24, default: '' },
  },
  { _id: false }
);

const vitalSignSchema = new mongoose.Schema(
  {
    patientId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Patient',
      required: true,
    },
    visitId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'PatientVisit',
      required: true,
    },
    recordedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    recordedAt: {
      type: Date,
      default: Date.now,
    },
    bloodPressureSystolic: { type: Number, min: 40, max: 300, default: null },
    bloodPressureDiastolic: { type: Number, min: 20, max: 200, default: null },
    temperatureC: { type: Number, min: 30, max: 45, default: null },
    weightKg: { type: Number, min: 0.5, max: 400, default: null },
    heightCm: { type: Number, min: 20, max: 260, default: null },
    bmi: { type: Number, min: 5, max: 120, default: null },
    pulseBpm: { type: Number, min: 20, max: 250, default: null },
    respiratoryRate: { type: Number, min: 5, max: 80, default: null },
    spo2Percent: { type: Number, min: 40, max: 100, default: null },
    customMeasurements: {
      type: [customMeasurementSchema],
      default: [],
    },
    notes: { type: String, trim: true, maxlength: 400, default: '' },
  },
  { timestamps: true }
);

vitalSignSchema.index({ visitId: 1, recordedAt: -1 });
vitalSignSchema.index({ patientId: 1, recordedAt: -1 });

vitalSignSchema.pre('validate', function computeBmi(next) {
  if (this.weightKg && this.heightCm && this.heightCm > 0) {
    const hMeters = this.heightCm / 100;
    this.bmi = Math.round((this.weightKg / (hMeters * hMeters)) * 10) / 10;
  }
  next();
});

const VitalSign = mongoose.model('VitalSign', vitalSignSchema);
export default VitalSign;
