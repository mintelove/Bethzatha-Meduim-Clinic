import mongoose from 'mongoose';
import { INVOICE_ITEM_TYPES } from '../config/constants.js';

const invoiceItemSchema = new mongoose.Schema(
  {
    invoiceId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Invoice',
      required: true,
    },
    itemType: {
      type: String,
      enum: INVOICE_ITEM_TYPES,
      required: true,
    },
    referenceModel: { type: String, default: '' },
    referenceId: { type: mongoose.Schema.Types.ObjectId, default: null },
    descriptionEn: { type: String, required: true, trim: true },
    descriptionAm: { type: String, trim: true, default: '' },
    quantity: { type: Number, required: true, min: 1 },
    unitPrice: { type: Number, required: true, min: 0 },
    lineTotal: { type: Number, required: true, min: 0 },
  },
  { timestamps: true }
);

invoiceItemSchema.index({ invoiceId: 1 });
invoiceItemSchema.index({ referenceModel: 1, referenceId: 1 });

const InvoiceItem = mongoose.model('InvoiceItem', invoiceItemSchema);
export default InvoiceItem;
