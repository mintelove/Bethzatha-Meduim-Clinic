import mongoose from 'mongoose';

const diagnosisSchema = new mongoose.Schema(
  {
    visitId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'PatientVisit',
      required: true,
    },
    consultationId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Consultation',
      required: true,
    },
    patientId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Patient',
      required: true,
    },
    doctorId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    description: { type: String, required: true, trim: true, maxlength: 300 },
    icd10Code: { type: String, trim: true, uppercase: true, maxlength: 20, default: '' },
    diagnosisType: {
      type: String,
      enum: ['PROVISIONAL', 'CONFIRMED', 'DIFFERENTIAL'],
      default: 'PROVISIONAL',
    },
    isPrimary: { type: Boolean, default: false },
    notes: { type: String, trim: true, maxlength: 400, default: '' },
  },
  { timestamps: true }
);

diagnosisSchema.index({ visitId: 1 });
diagnosisSchema.index({ patientId: 1, createdAt: -1 });

const Diagnosis = mongoose.model('Diagnosis', diagnosisSchema);
export default Diagnosis;
