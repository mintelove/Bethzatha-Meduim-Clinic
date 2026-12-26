import mongoose from 'mongoose';
import { DEFAULT_PAYMENT_METHODS } from '../config/constants.js';

const settingSchema = new mongoose.Schema(
  {
    key: {
      type: String,
      required: true,
      unique: true,
      default: 'GLOBAL',
    },
    clinicNameEn: { type: String, default: 'Bethzatha Medium Clinic' },
    clinicNameAm: { type: String, default: 'ቤተዛታ መካከለኛ ክሊኒክ' },
    clinicLogoUrl: { type: String, default: '' },
    address: { type: String, default: 'Addis Ababa, Ethiopia' },
    phone: { type: String, default: '+251-11-000-0000' },
    email: { type: String, default: 'info@betezataclinic.com' },
    currency: { type: String, default: 'ETB' },
    timezone: { type: String, default: 'Africa/Addis_Ababa' },
    defaultLanguage: { type: String, enum: ['en', 'am'], default: 'en' },
    defaultTheme: { type: String, enum: ['dark', 'light'], default: 'dark' },
    patientIdPrefix: { type: String, default: 'BMC', uppercase: true, trim: true },
    receiptHeaderNote: { type: String, default: 'Official Clinic Payment Receipt' },
    receiptFooterNote: { type: String, default: 'Thank you for choosing Bethzatha Medium Clinic.' },
    labReportHeaderNote: { type: String, default: 'Clinical Laboratory & Diagnostic Imaging Report' },
    labReportFooterNote: { type: String, default: 'Electronically verified diagnostic report.' },
    appointmentSlotMinutes: { type: Number, default: 30, min: 5, max: 240 },
    allowAppointments: { type: Boolean, default: true },
    registrationFee: { type: Number, default: 100, min: 0 },
    registrationFeeUpdatedAt: { type: Date, default: null },
    registrationFeeUpdatedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    receptionMaxReportDays: { type: Number, default: 7, min: 1, max: 3650 },
    receptionMaxReportDaysUpdatedAt: { type: Date, default: null },
    receptionMaxReportDaysUpdatedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    consultationFee: { type: Number, default: 200, min: 0 },
    ultrasoundFee: { type: Number, default: 500, min: 0 },
    bedAdmissionDailyFee: { type: Number, default: 400, min: 0 },
    bedAdmissionLateGraceMinutes: { type: Number, default: 60, min: 0, max: 720 },
    bedAdmissionFeeUpdatedAt: { type: Date, default: null },
    bedAdmissionFeeUpdatedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    allowPartialPayments: { type: Boolean, default: false },
    maxDiscountPercent: { type: Number, default: 20, min: 0, max: 100 },
    enabledPaymentMethods: {
      type: [String],
      default: [...DEFAULT_PAYMENT_METHODS],
    },
    lowStockDefaultThreshold: { type: Number, default: 20, min: 0 },
    expiryAlertDays: { type: Number, default: 60, min: 1 },
    expiryAlertsEnabled: { type: Boolean, default: true },
    expiryAlertLeadTime: { type: Number, default: 2, min: 1, max: 3650 },
    expiryAlertUnit: {
      type: String,
      enum: ['DAYS', 'WEEKS', 'MONTHS'],
      default: 'MONTHS',
    },
    expiryAlertUpdatedAt: { type: Date, default: null },
    expiryAlertUpdatedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    allowPartialDispensing: { type: Boolean, default: false },
    ultrasoundExamTypes: {
      type: [String],
      default: [
        'Abdominal Ultrasound',
        'Pelvic Ultrasound',
        'Obstetric Ultrasound',
        'Renal Ultrasound',
        'Thyroid Ultrasound',
        'Breast Ultrasound',
        'Prostate Ultrasound',
        'Soft Tissue Ultrasound',
      ],
    },
    updatedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
  },
  { timestamps: true }
);

const Setting = mongoose.model('Setting', settingSchema);

export const getOrCreateGlobalSettings = async () => {
  let settings = await Setting.findOne({ key: 'GLOBAL' });
  if (!settings) {
    settings = await Setting.create({ key: 'GLOBAL' });
  }
  return settings;
};

export default Setting;
