import { Router } from 'express';
import { ROLES } from '../config/constants.js';
import {
  authenticate,
  requirePasswordChangeCompleted,
} from '../middleware/auth.middleware.js';
import { authorizeRoles } from '../middleware/rbac.middleware.js';
import { validate } from '../middleware/validate.middleware.js';
import { requireIdempotencyKey } from '../middleware/idempotency.middleware.js';
import { idParamSchema } from '../validators/patient.validator.js';
import {
  createInvoiceSchema,
  listInvoicesQuerySchema,
  confirmPaymentSchema,
  reversePaymentSchema,
  listPaymentsQuerySchema,
} from '../validators/billing.validator.js';
import {
  getPolicy,
  postInvoice,
  getInvoices,
  getInvoiceById,
  postPayment,
  postReversePayment,
  getPayments,
  getReceipt,
  getReceiptPdf,
} from '../controllers/billing.controller.js';

const router = Router();

router.use(authenticate, requirePasswordChangeCompleted);

router.get(
  '/policy',
  authorizeRoles(ROLES.RECEPTIONIST, ROLES.SYSTEM_ADMIN),
  getPolicy
);
router.get(
  '/invoices',
  authorizeRoles(ROLES.RECEPTIONIST, ROLES.SYSTEM_ADMIN),
  validate(listInvoicesQuerySchema, 'query'),
  getInvoices
);
router.post(
  '/invoices',
  authorizeRoles(ROLES.RECEPTIONIST, ROLES.SYSTEM_ADMIN),
  validate(createInvoiceSchema),
  postInvoice
);
router.get(
  '/invoices/:id',
  authorizeRoles(ROLES.RECEPTIONIST, ROLES.SYSTEM_ADMIN),
  validate(idParamSchema, 'params'),
  getInvoiceById
);
router.get(
  '/payments',
  authorizeRoles(ROLES.RECEPTIONIST, ROLES.SYSTEM_ADMIN),
  validate(listPaymentsQuerySchema, 'query'),
  getPayments
);
router.post(
  '/payments',
  authorizeRoles(ROLES.RECEPTIONIST, ROLES.SYSTEM_ADMIN),
  requireIdempotencyKey,
  validate(confirmPaymentSchema),
  postPayment
);
router.post(
  '/payments/:id/reverse',
  authorizeRoles(ROLES.SYSTEM_ADMIN),
  requireIdempotencyKey,
  validate(idParamSchema, 'params'),
  validate(reversePaymentSchema),
  postReversePayment
);
router.get(
  '/receipts/:id',
  authorizeRoles(ROLES.RECEPTIONIST, ROLES.SYSTEM_ADMIN),
  validate(idParamSchema, 'params'),
  getReceipt
);
router.get(
  '/receipts/:id/pdf',
  authorizeRoles(ROLES.RECEPTIONIST, ROLES.SYSTEM_ADMIN),
  validate(idParamSchema, 'params'),
  getReceiptPdf
);

export default router;
