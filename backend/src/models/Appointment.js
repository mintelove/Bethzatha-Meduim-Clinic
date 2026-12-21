import mongoose from 'mongoose';

const appointmentSchema = new mongoose.Schema(
  {
    appointmentNumber: { type: String, required: true, trim: true, uppercase: true },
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
    appointmentDate: { type: String, required: true, trim: true }, // YYYY-MM-DD
    appointmentTime: { type: String, required: true, trim: true }, // HH:mm
    scheduledAt: { type: Date, required: true },
    reason: { type: String, required: true, trim: true, maxlength: 400 },
    status: {
      type: String,
      enum: ['SCHEDULED', 'CONFIRMED', 'CHECKED_IN', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED', 'RESCHEDULED', 'NO_SHOW'],
      default: 'SCHEDULED',
    },
    notes: { type: String, trim: true, maxlength: 500, default: '' },
    visitId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'PatientVisit',
      default: null,
    },
    checkedInAt: { type: Date, default: null },
    checkedInBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    startedAt: { type: Date, default: null },
    startedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    reminderSentAt: { type: Date, default: null },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    statusHistory: {
      type: [
        {
          status: String,
          changedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
          changedAt: { type: Date, default: Date.now },
          note: { type: String, default: '' },
        },
      ],
      default: [],
    },
  },
  { timestamps: true }
);

appointmentSchema.index({ appointmentNumber: 1 }, { unique: true });
appointmentSchema.index({ doctorId: 1, appointmentDate: 1, appointmentTime: 1 });
appointmentSchema.index({ patientId: 1, scheduledAt: -1 });
appointmentSchema.index({ status: 1, scheduledAt: 1 });

const Appointment = mongoose.model('Appointment', appointmentSchema);
export default Appointment;
