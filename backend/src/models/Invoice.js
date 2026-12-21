import mongoose from 'mongoose';
import { INVOICE_CATEGORIES, INVOICE_STATUSES } from '../config/constants.js';

const invoiceSchema = new mongoose.Schema(
  {
    invoiceNumber: { type: String, required: true, trim: true },
    visitId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'PatientVisit',
      default: null,
    },
    patientId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Patient',
      default: null,
    },
    customerType: {
      type: String,
      enum: ['PATIENT', 'WALK_IN'],
      default: 'PATIENT',
    },
    walkInCustomerName: { type: String, trim: true, maxlength: 140, default: '' },
    walkInCustomerPhone: { type: String, trim: true, maxlength: 40, default: '' },
    invoiceCategory: {
      type: String,
      enum: INVOICE_CATEGORIES,
      required: true,
    },
    subtotalAmount: { type: Number, required: true, min: 0 },
    discountAmount: { type: Number, default: 0, min: 0 },
    totalAmount: { type: Number, required: true, min: 0 },
    paidAmount: { type: Number, default: 0, min: 0 },
    refundedAmount: { type: Number, default: 0, min: 0 },
    balanceAmount: { type: Number, required: true, min: 0 },
    status: {
      type: String,
      enum: INVOICE_STATUSES,
      default: 'UNPAID',
    },
    notes: { type: String, trim: true, maxlength: 300, default: '' },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    paidAt: { type: Date, default: null },
  },
  { timestamps: true }
);

invoiceSchema.index({ invoiceNumber: 1 }, { unique: true });
invoiceSchema.index({ visitId: 1, invoiceCategory: 1 });
invoiceSchema.index({ patientId: 1, createdAt: -1 });
invoiceSchema.index({ status: 1, invoiceCategory: 1, createdAt: -1 });

const Invoice = mongoose.model('Invoice', invoiceSchema);
export default Invoice;
