import mongoose from 'mongoose';
import { BED_STATUSES } from '../config/constants.js';

const clinicBedSchema = new mongoose.Schema(
  {
    roomId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'ClinicRoom',
      required: true,
    },
    bedNumber: {
      type: String,
      required: true,
      trim: true,
      uppercase: true,
      maxlength: 30,
    },
    code: {
      type: String,
      required: true,
      trim: true,
      uppercase: true,
      maxlength: 50,
    },
    status: {
      type: String,
      enum: Object.values(BED_STATUSES),
      default: BED_STATUSES.AVAILABLE,
    },
    dailyPrice: {
      type: Number,
      min: 0,
      default: null,
    },
    currentAdmissionId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Admission',
      default: null,
    },
    notes: {
      type: String,
      trim: true,
      maxlength: 300,
      default: '',
    },
    isActive: {
      type: Boolean,
      default: true,
    },
    updatedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
  },
  { timestamps: true }
);

clinicBedSchema.index({ roomId: 1, bedNumber: 1 }, { unique: true });
clinicBedSchema.index({ code: 1 }, { unique: true });
clinicBedSchema.index({ status: 1, isActive: 1 });

const ClinicBed = mongoose.model('ClinicBed', clinicBedSchema);
export default ClinicBed;
