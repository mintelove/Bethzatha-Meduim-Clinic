import { Router } from 'express';
import { ROLES } from '../config/constants.js';
import {
  authenticate,
  requirePasswordChangeCompleted,
} from '../middleware/auth.middleware.js';
import { authorizeRoles } from '../middleware/rbac.middleware.js';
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
  getAdminUltrasoundTemplates,
  getAdminUltrasoundTemplate,
  postAdminUltrasoundTemplate,
  patchAdminUltrasoundTemplate,
  patchAdminUltrasoundTemplateStatus,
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
router.get('/reports/operational', validate(operationalReportQuerySchema, 'query'), getOpsReport);
router.get('/settings', getSettings);
router.patch('/settings', validate(updateSettingsSchema), patchSettings);

// Backups & Restore Verification
router.get('/backups', getBackups);
router.post('/backups', postCreateBackup);
router.post('/backups/:id/verify-restore', validate(idParamSchema, 'params'), postVerifyBackupRestore);
router.get('/backups/:id/download', validate(idParamSchema, 'params'), getBackupDownload);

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

export default router;
