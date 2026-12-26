import { Router } from 'express';
import { ROLES } from '../config/constants.js';
import {
  authenticate,
  requirePasswordChangeCompleted,
} from '../middleware/auth.middleware.js';
import { authorizeRoles, authorizeExactRoles } from '../middleware/rbac.middleware.js';
import { validate } from '../middleware/validate.middleware.js';
import {
  dateWindowQuerySchema,
  financialReportQuerySchema,
  operationalReportQuerySchema,
  updateSettingsSchema,
  createUltrasoundTemplateSchema,
  updateUltrasoundTemplateSchema,
  toggleUltrasoundTemplateStatusSchema,
  listUltrasoundTemplatesQuerySchema,
  executeDataResetSchema,
  toggleDeveloperAccessSchema,
  restorePreviewSchema,
  restorePreviewUploadSchema,
  restoreExecuteSchema,
  restoreExecuteUploadSchema,
  expirySettingsSchema,
  expiryAlertsQuerySchema,
  drugStockProfitQuerySchema,
  migrateDrugCostsSchema,
} from '../validators/admin.validator.js';
import {
  getDashboard,
  getFinanceReport,
  getOpsReport,
  getSettings,
  patchSettings,
  getBackups,
  postCreateBackup,
  postVerifyBackupRestore,
  getBackupDownload,
  getExportExcelBackup,
  getExportPdfBackupReport,
  postPreviewBackupRestore,
  postPreviewUploadedBackupRestore,
  postExecuteBackupRestore,
  postExecuteUploadedBackupRestore,
  getDataResetSummary,
  postExecuteDataReset,
  getAdminDeveloperStatus,
  patchAdminDeveloperStatus,
  getAdminUltrasoundTemplates,
  getAdminUltrasoundTemplate,
  postAdminUltrasoundTemplate,
  patchAdminUltrasoundTemplate,
  patchAdminUltrasoundTemplateStatus,
  getExpiryAlerts,
  getExpirySettings,
  patchExpirySettings,
  postResetExpirySettings,
  getDrugStockProfit,
  postMigrateDrugCosts,
} from '../controllers/admin.controller.js';
import { idParamSchema } from '../validators/appointment.validator.js';

const router = Router();

router.use(
  authenticate,
  requirePasswordChangeCompleted,
  authorizeRoles(ROLES.SYSTEM_ADMIN)
);

router.get('/dashboard', validate(dateWindowQuerySchema, 'query'), getDashboard);
router.get('/reports/financial', validate(financialReportQuerySchema, 'query'), getFinanceReport);
router.get('/reports/drug-stock-profit', validate(drugStockProfitQuerySchema, 'query'), getDrugStockProfit);
router.post('/reports/drug-stock-profit/migrate-costs', validate(migrateDrugCostsSchema), postMigrateDrugCosts);
router.get('/reports/operational', validate(operationalReportQuerySchema, 'query'), getOpsReport);
router.get('/settings', getSettings);
router.patch('/settings', validate(updateSettingsSchema), patchSettings);

// Backups, Exports & Restore (MongoDB EJSON, Excel, PDF, Merge/Overwrite)
router.get('/backups', getBackups);
router.post('/backups', postCreateBackup);
router.get('/backups/export/excel', getExportExcelBackup);
router.get('/backups/export/pdf', getExportPdfBackupReport);
router.post('/backups/restore-preview-upload', validate(restorePreviewUploadSchema), postPreviewUploadedBackupRestore);
router.post('/backups/restore-upload', validate(restoreExecuteUploadSchema), postExecuteUploadedBackupRestore);
router.post('/backups/:id/verify-restore', validate(idParamSchema, 'params'), postVerifyBackupRestore);
router.post('/backups/:id/restore-preview', validate(idParamSchema, 'params'), validate(restorePreviewSchema), postPreviewBackupRestore);
router.post('/backups/:id/restore', validate(idParamSchema, 'params'), validate(restoreExecuteSchema), postExecuteBackupRestore);
router.get('/backups/:id/download', validate(idParamSchema, 'params'), getBackupDownload);

// Reset & Data Management (Double Admin password + automatic safety backup)
router.get('/data/reset-summary', getDataResetSummary);
router.post('/data/reset', validate(executeDataResetSchema), postExecuteDataReset);

// Developer Access Management — strictly DEVELOPER-only (invisible & blocked for Default Admin)
router.get('/developer', authorizeExactRoles(ROLES.DEVELOPER), getAdminDeveloperStatus);
router.patch(
  '/developer/:id/status',
  authorizeExactRoles(ROLES.DEVELOPER),
  validate(idParamSchema, 'params'),
  validate(toggleDeveloperAccessSchema),
  patchAdminDeveloperStatus
);

// Ultrasound Report Templates Management
router.get('/ultrasound-templates', validate(listUltrasoundTemplatesQuerySchema, 'query'), getAdminUltrasoundTemplates);
router.get('/ultrasound-templates/:id', validate(idParamSchema, 'params'), getAdminUltrasoundTemplate);
router.post('/ultrasound-templates', validate(createUltrasoundTemplateSchema), postAdminUltrasoundTemplate);
router.patch(
  '/ultrasound-templates/:id',
  validate(idParamSchema, 'params'),
  validate(updateUltrasoundTemplateSchema),
  patchAdminUltrasoundTemplate
);
router.patch(
  '/ultrasound-templates/:id/status',
  validate(idParamSchema, 'params'),
  validate(toggleUltrasoundTemplateStatusSchema),
  patchAdminUltrasoundTemplateStatus
);

// Admin-Only Drug Expiry Notification System (strictly forbidden to non-Admin roles)
router.get('/expiry-alerts', validate(expiryAlertsQuerySchema, 'query'), getExpiryAlerts);
router.get('/expiry-settings', getExpirySettings);
router.patch('/expiry-settings', validate(expirySettingsSchema), patchExpirySettings);
router.post('/expiry-settings/reset', postResetExpirySettings);

export default router;
