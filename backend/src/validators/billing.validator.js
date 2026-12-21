import { z } from 'zod';
import { DATE_PRESETS } from './admin.validator.js';
import {
  INVOICE_CATEGORIES,
  INVOICE_ITEM_TYPES,
  INVOICE_STATUSES,
} from '../config/constants.js';

const objectIdRegex = /^[a-f\d]{24}$/i;

export const createInvoiceSchema = z.object({
  visitId: z.string().regex(objectIdRegex, 'Valid visitId is required.'),
  invoiceCategory: z.enum(INVOICE_CATEGORIES),
  discountAmount: z.coerce.number().min(0).optional().default(0),
  notes: z.string().trim().max(300).optional().default(''),
  items: z
    .array(
      z.object({
        itemType: z.enum(INVOICE_ITEM_TYPES),
        descriptionEn: z.string().trim().min(1).max(160),
        descriptionAm: z.string().trim().max(160).optional().default(''),
        quantity: z.coerce.number().int().min(1).max(1000),
        unitPrice: z.coerce.number().min(0).max(1000000),
      })
    )
    .min(1, 'At least one invoice item is required.'),
});

export const listInvoicesQuerySchema = z.object({
  q: z.string().trim().max(100).optional(),
  status: z.enum(['ALL', ...INVOICE_STATUSES]).optional().default('ALL'),
  category: z.enum(['ALL', ...INVOICE_CATEGORIES]).optional().default('ALL'),
  preset: z.string().trim().max(40).optional(),
  datePreset: z.string().trim().max(40).optional(),
  date: z.string().trim().max(30).optional(),
  singleDate: z.string().trim().max(30).optional(),
  startDate: z.string().trim().max(30).optional(),
  endDate: z.string().trim().max(30).optional(),
  dateRanges: z.any().optional(),
  timezone: z.string().trim().max(80).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export const confirmPaymentSchema = z.object({
  invoiceId: z.string().regex(objectIdRegex, 'Valid invoiceId is required.'),
  amount: z.coerce.number().positive('Payment amount must be greater than zero.'),
  paymentMethod: z.string().trim().min(2).max(40),
  externalTransactionRef: z.string().trim().max(100).optional().default(''),
  notes: z.string().trim().max(300).optional().default(''),
});

export const reversePaymentSchema = z.object({
  reason: z.string().trim().min(3, 'Reversal reason is required.').max(300),
});

export const receptionDateWindowQuerySchema = z.object({
  preset: z.enum(DATE_PRESETS).default('TODAY'),
  datePreset: z.string().trim().max(40).optional(),
  date: z.string().trim().max(30).optional(),
  singleDate: z.string().trim().max(30).optional(),
  startDate: z.string().trim().max(30).optional(),
  endDate: z.string().trim().max(30).optional(),
  dateRanges: z.any().optional(),
  timezone: z.string().trim().max(80).optional(),
});

export const listPaymentsQuerySchema = z.object({
  q: z.string().trim().max(100).optional(),
  status: z.enum(['ALL', 'COMPLETED', 'REVERSED']).optional().default('ALL'),
  preset: z.enum(DATE_PRESETS).optional(),
  datePreset: z.string().trim().max(40).optional(),
  date: z.string().trim().max(30).optional(),
  singleDate: z.string().trim().max(30).optional(),
  startDate: z.string().trim().max(30).optional(),
  endDate: z.string().trim().max(30).optional(),
  dateRanges: z.any().optional(),
  timezone: z.string().trim().max(80).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export const stockOverviewQuerySchema = z.object({
  q: z.string().trim().max(100).optional(),
  category: z.string().trim().max(100).optional(),
  availability: z
    .enum(['ALL', 'AVAILABLE', 'IN_STOCK', 'LOW_STOCK', 'CRITICAL_STOCK', 'OUT_OF_STOCK', 'UNVERIFIED', 'UNVERIFIED_SAMPLE', 'NEAR_EXPIRY', 'EXPIRED'])
    .optional()
    .default('ALL'),
  warningOnly: z.enum(['true', 'false']).optional().default('false'),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(500).default(50),
});
