import { asyncHandler } from '../utils/asyncHandler.js';
import { sendSuccess } from '../utils/ApiResponse.js';
import {
  getReceptionDashboardSummary,
  getBillingPolicy,
  createInvoice,
  listInvoices,
  getInvoiceDetails,
  confirmPayment,
  reversePayment,
  listPayments,
  getReceiptById,
  generateReceiptPdfBuffer,
} from '../services/billing.service.js';
import { getReceptionStockOverview } from '../services/stock.service.js';

const extractReqMeta = (req) => ({
  ip: req.ip,
  userAgent: req.get('user-agent') || '',
});

export const getReceptionDashboard = asyncHandler(async (req, res) => {
  const data = await getReceptionDashboardSummary(req.query, req.user);
  return sendSuccess(res, {
    message: 'Reception dashboard metrics retrieved.',
    data,
  });
});

export const getPolicy = asyncHandler(async (_req, res) => {
  const data = await getBillingPolicy();
  return sendSuccess(res, {
    message: 'Billing policy retrieved.',
    data,
  });
});

export const postInvoice = asyncHandler(async (req, res) => {
  const data = await createInvoice(req.body, req.user, extractReqMeta(req));
  return sendSuccess(res, {
    statusCode: 201,
    message: 'Invoice created successfully.',
    data,
  });
});

export const getInvoices = asyncHandler(async (req, res) => {
  const result = await listInvoices(req.query);
  return sendSuccess(res, {
    message: 'Invoices retrieved.',
    data: { invoices: result.invoices },
    meta: result.meta,
  });
});

export const getInvoiceById = asyncHandler(async (req, res) => {
  const data = await getInvoiceDetails(req.params.id);
  return sendSuccess(res, {
    message: 'Invoice details retrieved.',
    data,
  });
});

export const postPayment = asyncHandler(async (req, res) => {
  const result = await confirmPayment(
    req.body,
    req.idempotencyKey,
    req.user,
    extractReqMeta(req)
  );
  return sendSuccess(res, {
    statusCode: result.idempotentReplay ? 200 : 201,
    message: result.idempotentReplay
      ? 'Payment already processed for this Idempotency-Key.'
      : 'Payment confirmed and receipt issued.',
    data: result,
  });
});

export const postReversePayment = asyncHandler(async (req, res) => {
  const result = await reversePayment(
    req.params.id,
    req.body,
    req.idempotencyKey,
    req.user,
    extractReqMeta(req)
  );
  return sendSuccess(res, {
    statusCode: result.idempotentReplay ? 200 : 201,
    message: 'Payment reversal recorded.',
    data: result,
  });
});

export const getPayments = asyncHandler(async (req, res) => {
  const result = await listPayments(req.query, req.user);
  return sendSuccess(res, {
    message: 'Payments retrieved.',
    data: { payments: result.payments },
    meta: result.meta,
  });
});

export const getReceipt = asyncHandler(async (req, res) => {
  const receipt = await getReceiptById(req.params.id);
  return sendSuccess(res, {
    message: 'Receipt retrieved.',
    data: { receipt },
  });
});

export const getReceiptPdf = asyncHandler(async (req, res) => {
  const pdfBuffer = await generateReceiptPdfBuffer(req.params.id);
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader(
    'Content-Disposition',
    `inline; filename="receipt-${req.params.id}.pdf"`
  );
  return res.send(pdfBuffer);
});

export const getStockOverview = asyncHandler(async (req, res) => {
  const result = await getReceptionStockOverview(req.query);
  return sendSuccess(res, {
    message: 'Medicine stock overview retrieved.',
    data: {
      items: result.items,
      categories: result.categories,
      expiryAlertDays: result.expiryAlertDays,
    },
    meta: result.meta,
  });
});
