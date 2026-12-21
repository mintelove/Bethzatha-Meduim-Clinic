import mongoose from 'mongoose';

const allergySchema = new mongoose.Schema(
  {
    patientId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Patient',
      required: true,
    },
    visitId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'PatientVisit',
      default: null,
    },
    allergen: { type: String, required: true, trim: true, maxlength: 120 },
    category: {
      type: String,
      enum: ['MEDICATION', 'FOOD', 'ENVIRONMENTAL', 'OTHER'],
      default: 'MEDICATION',
    },
    severity: {
      type: String,
      enum: ['MILD', 'MODERATE', 'SEVERE', 'LIFE_THREATENING'],
      default: 'MODERATE',
    },
    reaction: { type: String, trim: true, maxlength: 200, default: '' },
    status: {
      type: String,
      enum: ['ACTIVE', 'INACTIVE', 'RESOLVED'],
      default: 'ACTIVE',
    },
    recordedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
  },
  { timestamps: true }
);

allergySchema.index({ patientId: 1, status: 1 });

const Allergy = mongoose.model('Allergy', allergySchema);
export default Allergy;
