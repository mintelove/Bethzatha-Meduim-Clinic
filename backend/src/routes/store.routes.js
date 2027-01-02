import { Router } from 'express';
import { ROLES } from '../config/constants.js';
import {
  authenticate,
  requirePasswordChangeCompleted,
} from '../middleware/auth.middleware.js';
import { authorizeRoles } from '../middleware/rbac.middleware.js';
import { validate } from '../middleware/validate.middleware.js';
import { requireIdempotencyKey } from '../middleware/idempotency.middleware.js';
import {
  idParamSchema,
  createCategorySchema,
  updateCategorySchema,
  reassignCategorySchema,
  createMedicineSchema,
  updateMedicineSchema,
  createSupplierSchema,
  updateSupplierSchema,
  createPurchaseSchema,
  directBatchSchema,
  verifyBatchSchema,
  updateBatchSchema,
  updateExpirySettingSchema,
  batchAdjustmentSchema,
  createManualPrescriptionSchema,
  dispensePrescriptionSchema,
  stockCheckSchema,
  reportOutOfStockSchema,
  ledgerQuerySchema,
  reportQuerySchema,
  profitQuerySchema,
  walkInSaleSchema,
  listWalkInSalesQuerySchema,
} from '../validators/store.validator.js';
import {
  getDashboard,
  getCategories,
  postCategory,
  patchCategory,
  removeCategory,
  postReassignCategory,
  getMedicines,
  postMedicine,
  patchMedicine,
  removeMedicine,
  getSuppliers,
  postSupplier,
  patchSupplier,
  postPurchase,
  getPurchases,
  getBatches,
  getBatchById,
  postDirectBatch,
  patchVerifyBatch,
  patchBatch,
  postInitializeDefaultBatches,
  patchExpiryWindow,
  postBatchAdjustment,
  getLedger,
  getReconciliation,
  getDispensingQueue,
  postManualPrescription,
  getPrescriptionDetail,
  postEnsureInvoice,
  postDispense,
  postReceiveManualRx,
  postManualRxStockCheck,
  postManualRxOutOfStock,
  postDischargePrescription,
  postPrepareSelectedPayment,
  getReports,
  getProfitSummary,
  getMedicineProfit,
  postWalkInSale,
  getWalkInSales,
} from '../controllers/store.controller.js';

const router = Router();

router.use(authenticate, requirePasswordChangeCompleted);

// Dashboard & Alerts
router.get(
  '/dashboard',
  authorizeRoles(ROLES.SYSTEM_ADMIN, ROLES.RECEPTIONIST),
  getDashboard
);

// Categories & Medicine Catalog
router.get(
  '/categories',
  authorizeRoles(ROLES.SYSTEM_ADMIN, ROLES.RECEPTIONIST, ROLES.OPD_DOCTOR),
  getCategories
);
router.post(
  '/categories',
  authorizeRoles(ROLES.SYSTEM_ADMIN),
  validate(createCategorySchema),
  postCategory
);
router.patch(
  '/categories/:id',
  authorizeRoles(ROLES.SYSTEM_ADMIN),
  validate(idParamSchema, 'params'),
  validate(updateCategorySchema),
  patchCategory
);
router.delete(
  '/categories/:id',
  authorizeRoles(ROLES.SYSTEM_ADMIN),
  validate(idParamSchema, 'params'),
  removeCategory
);
router.post(
  '/categories/:id/reassign',
  authorizeRoles(ROLES.SYSTEM_ADMIN),
  validate(idParamSchema, 'params'),
  validate(reassignCategorySchema),
  postReassignCategory
);

router.get(
  '/medicines',
  authorizeRoles(ROLES.SYSTEM_ADMIN, ROLES.RECEPTIONIST, ROLES.OPD_DOCTOR),
  getMedicines
);
router.post(
  '/medicines',
  authorizeRoles(ROLES.SYSTEM_ADMIN),
  validate(createMedicineSchema),
  postMedicine
);
router.patch(
  '/medicines/:id',
  authorizeRoles(ROLES.SYSTEM_ADMIN),
  validate(idParamSchema, 'params'),
  validate(updateMedicineSchema),
  patchMedicine
);
router.delete(
  '/medicines/:id',
  authorizeRoles(ROLES.SYSTEM_ADMIN),
  validate(idParamSchema, 'params'),
  removeMedicine
);

// Suppliers
router.get('/suppliers', authorizeRoles(ROLES.SYSTEM_ADMIN), getSuppliers);
router.post(
  '/suppliers',
  authorizeRoles(ROLES.SYSTEM_ADMIN),
  validate(createSupplierSchema),
  postSupplier
);
router.patch(
  '/suppliers/:id',
  authorizeRoles(ROLES.SYSTEM_ADMIN),
  validate(idParamSchema, 'params'),
  validate(updateSupplierSchema),
  patchSupplier
);

// Purchases (Stock-In)
router.get('/purchases', authorizeRoles(ROLES.SYSTEM_ADMIN), getPurchases);
router.post(
  '/purchases',
  authorizeRoles(ROLES.SYSTEM_ADMIN),
  validate(createPurchaseSchema),
  postPurchase
);

// Batches & Stock Ledger
router.get(
  '/batches',
  authorizeRoles(ROLES.SYSTEM_ADMIN, ROLES.RECEPTIONIST, ROLES.OPD_DOCTOR),
  getBatches
);
router.get(
  '/batches/:id',
  authorizeRoles(ROLES.SYSTEM_ADMIN),
  validate(idParamSchema, 'params'),
  getBatchById
);
router.post(
  '/batches',
  authorizeRoles(ROLES.SYSTEM_ADMIN),
  validate(directBatchSchema),
  postDirectBatch
);
router.post(
  '/batches/initialize-defaults',
  authorizeRoles(ROLES.SYSTEM_ADMIN),
  postInitializeDefaultBatches
);
router.patch(
  '/batches/:id/verify',
  authorizeRoles(ROLES.SYSTEM_ADMIN),
  validate(idParamSchema, 'params'),
  validate(verifyBatchSchema),
  patchVerifyBatch
);
router.patch(
  '/batches/:id',
  authorizeRoles(ROLES.SYSTEM_ADMIN),
  validate(idParamSchema, 'params'),
  validate(updateBatchSchema),
  patchBatch
);
router.patch(
  '/settings/expiry-window',
  authorizeRoles(ROLES.SYSTEM_ADMIN),
  validate(updateExpirySettingSchema),
  patchExpiryWindow
);
router.post(
  '/adjustments',
  authorizeRoles(ROLES.SYSTEM_ADMIN),
  validate(batchAdjustmentSchema),
  postBatchAdjustment
);
router.get(
  '/ledger',
  authorizeRoles(ROLES.SYSTEM_ADMIN),
  validate(ledgerQuerySchema, 'query'),
  getLedger
);
router.get(
  '/reconcile',
  authorizeRoles(ROLES.SYSTEM_ADMIN),
  getReconciliation
);

// Prescription Dispensing (Reception / Pharmacy)
router.get(
  '/prescriptions',
  authorizeRoles(ROLES.RECEPTIONIST, ROLES.SYSTEM_ADMIN),
  getDispensingQueue
);
router.post(
  '/prescriptions/manual',
  authorizeRoles(ROLES.RECEPTIONIST, ROLES.SYSTEM_ADMIN),
  validate(createManualPrescriptionSchema),
  postManualPrescription
);
router.get(
  '/prescriptions/:id',
  authorizeRoles(ROLES.RECEPTIONIST, ROLES.SYSTEM_ADMIN),
  validate(idParamSchema, 'params'),
  getPrescriptionDetail
);
router.post(
  '/prescriptions/:id/invoice',
  authorizeRoles(ROLES.RECEPTIONIST, ROLES.SYSTEM_ADMIN),
  validate(idParamSchema, 'params'),
  postEnsureInvoice
);
router.post(
  '/prescriptions/:id/dispense',
  authorizeRoles(ROLES.RECEPTIONIST, ROLES.SYSTEM_ADMIN),
  validate(idParamSchema, 'params'),
  validate(dispensePrescriptionSchema),
  postDispense
);
router.post(
  '/prescriptions/:id/receive',
  authorizeRoles(ROLES.RECEPTIONIST, ROLES.SYSTEM_ADMIN),
  validate(idParamSchema, 'params'),
  postReceiveManualRx
);
router.post(
  '/prescriptions/:id/stock-check',
  authorizeRoles(ROLES.RECEPTIONIST, ROLES.SYSTEM_ADMIN),
  validate(idParamSchema, 'params'),
  validate(stockCheckSchema),
  postManualRxStockCheck
);
router.post(
  '/prescriptions/:id/report-out-of-stock',
  authorizeRoles(ROLES.RECEPTIONIST, ROLES.SYSTEM_ADMIN),
  validate(idParamSchema, 'params'),
  validate(reportOutOfStockSchema),
  postManualRxOutOfStock
);
router.post(
  '/prescriptions/:id/discharge',
  authorizeRoles(ROLES.RECEPTIONIST, ROLES.SYSTEM_ADMIN, ROLES.OPD_DOCTOR),
  validate(idParamSchema, 'params'),
  postDischargePrescription
);
router.post(
  '/prescriptions/:id/prepare-payment',
  authorizeRoles(ROLES.RECEPTIONIST, ROLES.SYSTEM_ADMIN),
  validate(idParamSchema, 'params'),
  postPrepareSelectedPayment
);

// Reports & PDF / Excel Exports
router.get(
  '/reports',
  authorizeRoles(ROLES.SYSTEM_ADMIN),
  validate(reportQuerySchema, 'query'),
  getReports
);

// Admin-Only Pharmacy Profit & Sales Analytics
router.get(
  '/profit',
  authorizeRoles(ROLES.SYSTEM_ADMIN),
  validate(profitQuerySchema, 'query'),
  getProfitSummary
);
router.get(
  '/profit/medicines/:id',
  authorizeRoles(ROLES.SYSTEM_ADMIN),
  validate(idParamSchema, 'params'),
  validate(profitQuerySchema, 'query'),
  getMedicineProfit
);

// Reception Pharmacy POS / Walk-in Sales
router.get(
  '/pos/sales',
  authorizeRoles(ROLES.RECEPTIONIST, ROLES.SYSTEM_ADMIN),
  validate(listWalkInSalesQuerySchema, 'query'),
  getWalkInSales
);
router.post(
  '/pos/sales',
  authorizeRoles(ROLES.RECEPTIONIST, ROLES.SYSTEM_ADMIN),
  requireIdempotencyKey,
  validate(walkInSaleSchema),
  postWalkInSale
);

export default router;
