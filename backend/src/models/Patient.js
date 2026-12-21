import mongoose from 'mongoose';
import { SEX_VALUES } from '../config/constants.js';

const patientSchema = new mongoose.Schema(
  {
    patientCode: {
      type: String,
      required: true,
      trim: true,
      uppercase: true,
    },
    firstName: {
      type: String,
      required: false,
      trim: true,
      maxlength: 80,
      default: '',
    },
    middleName: {
      type: String,
      trim: true,
      maxlength: 80,
      default: '',
    },
    lastName: {
      type: String,
      required: false,
      trim: true,
      maxlength: 80,
      default: '',
    },
    fullName: {
      type: String,
      required: true,
      trim: true,
      maxlength: 160,
    },
    fullNameNormalized: {
      type: String,
      required: true,
      lowercase: true,
      trim: true,
    },
    sex: {
      type: String,
      enum: SEX_VALUES,
      required: true,
    },
    dateOfBirth: {
      type: Date,
      default: null,
    },
    ageYears: {
      type: Number,
      min: 0,
      max: 130,
      default: null,
    },
    phone: {
      type: String,
      required: true,
      trim: true,
      maxlength: 30,
    },
    phoneNormalized: {
      type: String,
      required: true,
      trim: true,
    },
    address: {
      type: String,
      required: true,
      trim: true,
      maxlength: 200,
    },
    subCity: { type: String, trim: true, maxlength: 80, default: '' },
    kebele: { type: String, trim: true, maxlength: 40, default: '' },
    bloodGroup: {
      type: String,
      enum: ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-', 'UNKNOWN'],
      default: 'UNKNOWN',
    },
    maritalStatus: {
      type: String,
      enum: ['SINGLE', 'MARRIED', 'DIVORCED', 'WIDOWED', 'OTHER', ''],
      default: '',
    },
    occupation: { type: String, trim: true, maxlength: 80, default: '' },
    emergencyContactName: { type: String, trim: true, maxlength: 100, default: '' },
    emergencyContactPhone: { type: String, trim: true, maxlength: 30, default: '' },
    emergencyContactRelation: { type: String, trim: true, maxlength: 60, default: '' },
    qrPayloadHash: {
      type: String,
      required: true,
    },
    registrationDate: {
      type: Date,
      default: Date.now,
    },
    registeredBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    updatedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    isActive: {
      type: Boolean,
      default: true,
    },
  },
  {
    timestamps: true,
    toJSON: {
      transform(_doc, ret) {
        delete ret.__v;
        return ret;
      },
    },
  }
);

patientSchema.index({ patientCode: 1 }, { unique: true });
patientSchema.index({ qrPayloadHash: 1 }, { unique: true });
patientSchema.index({ phoneNormalized: 1 });
patientSchema.index({ fullNameNormalized: 1, phoneNormalized: 1 });
patientSchema.index({ registrationDate: -1 });

patientSchema.pre('validate', function syncPatientNormalized(next) {
  const legacyFull = [this.firstName, this.middleName, this.lastName]
    .map((p) => (p ? p.trim() : ''))
    .filter(Boolean)
    .join(' ');
  const resolved = (this.fullName || legacyFull || '').trim().replace(/\s+/g, ' ');
  if (resolved) {
    this.fullName = resolved;
    this.fullNameNormalized = resolved.toLowerCase();
  }
  if (this.phone) {
    this.phoneNormalized = this.phone.replace(/[\s()-]/g, '');
  }
  next();
});

const Patient = mongoose.model('Patient', patientSchema);
export default Patient;
