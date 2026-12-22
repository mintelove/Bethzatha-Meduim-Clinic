import { Router } from 'express';
import { ROLES } from '../config/constants.js';
import {
  authenticate,
  requirePasswordChangeCompleted,
} from '../middleware/auth.middleware.js';
import { authorizeRoles } from '../middleware/rbac.middleware.js';
import { validate } from '../middleware/validate.middleware.js';
import {
  idParamSchema,
  listLabRequestsQuerySchema,
  listHistoricalReportsQuerySchema,
  searchHistoryPatientsQuerySchema,
  collectSampleSchema,
  saveLabResultSchema,
  generateInterpretationSchema,
  finalizeLabReportSchema,
  amendLabResultSchema,
  createCategorySchema,
  updateCategorySchema,
  createTestTypeSchema,
  updateTestTypeSchema,
  returnLabForPaymentSchema,
} from '../validators/lab.validator.js';
import {
  getLabDashboard,
  getRequests,
  getHistoricalReports,
  getHistoryPatients,
  getRequestById,
  getOpdDoctors,
  postCollectSample,
  postStartTesting,
  postSaveResult,
  postGenerateInterpretation,
  postFinalizeReport,
  postAmendResult,
  getReportPdf,
  postCategory,
  patchCategory,
  removeCategory,
  postTestType,
  patchTestType,
  removeTestType,
  getTestTemplateHistory,
  postReturnLabForPayment,
} from '../controllers/lab.controller.js';
import { getCatalog } from '../controllers/opd.controller.js';

const router = Router();

router.use(authenticate, requirePasswordChangeCompleted);

router.get(
  '/dashboard',
  authorizeRoles(ROLES.LABORATORY, ROLES.SYSTEM_ADMIN),
  getLabDashboard
);
router.get(
  '/requests',
  authorizeRoles(ROLES.LABORATORY, ROLES.SYSTEM_ADMIN),
  validate(listLabRequestsQuerySchema, 'query'),
  getRequests
);
router.get(
  '/history/reports',
  authorizeRoles(ROLES.LABORATORY, ROLES.OPD_DOCTOR, ROLES.SYSTEM_ADMIN),
  validate(listHistoricalReportsQuerySchema, 'query'),
  getHistoricalReports
);
router.get(
  '/history/patients',
  authorizeRoles(ROLES.LABORATORY, ROLES.OPD_DOCTOR, ROLES.SYSTEM_ADMIN),
  validate(searchHistoryPatientsQuerySchema, 'query'),
  getHistoryPatients
);
router.get(
  '/opd-doctors',
  authorizeRoles(ROLES.LABORATORY, ROLES.OPD_DOCTOR, ROLES.RECEPTIONIST, ROLES.SYSTEM_ADMIN),
  getOpdDoctors
);
router.get(
  '/requests/:id',
  authorizeRoles(ROLES.LABORATORY, ROLES.OPD_DOCTOR, ROLES.SYSTEM_ADMIN),
  validate(idParamSchema, 'params'),
  getRequestById
);
router.post(
  '/requests/:id/collect-sample',
  authorizeRoles(ROLES.LABORATORY),
  validate(idParamSchema, 'params'),
  validate(collectSampleSchema),
  postCollectSample
);
router.post(
  '/requests/:id/start-testing',
  authorizeRoles(ROLES.LABORATORY),
  validate(idParamSchema, 'params'),
  postStartTesting
);
router.post(
  '/requests/:id/results',
  authorizeRoles(ROLES.LABORATORY),
  validate(idParamSchema, 'params'),
  validate(saveLabResultSchema),
  postSaveResult
);
router.post(
  '/requests/:id/generate-interpretation',
  authorizeRoles(ROLES.LABORATORY, ROLES.SYSTEM_ADMIN),
  validate(idParamSchema, 'params'),
  validate(generateInterpretationSchema),
  postGenerateInterpretation
);
router.post(
  '/requests/:id/finalize',
  authorizeRoles(ROLES.LABORATORY),
  validate(idParamSchema, 'params'),
  validate(finalizeLabReportSchema),
  postFinalizeReport
);
router.post(
  '/requests/:id/amend',
  authorizeRoles(ROLES.LABORATORY, ROLES.SYSTEM_ADMIN),
  validate(idParamSchema, 'params'),
  validate(amendLabResultSchema),
  postAmendResult
);
router.post(
  '/requests/:id/return-for-payment',
  authorizeRoles(ROLES.LABORATORY, ROLES.SYSTEM_ADMIN),
  validate(idParamSchema, 'params'),
  validate(returnLabForPaymentSchema),
  postReturnLabForPayment
);
router.get(
  '/requests/:id/report-pdf',
  authorizeRoles(ROLES.LABORATORY, ROLES.OPD_DOCTOR, ROLES.RECEPTIONIST, ROLES.SYSTEM_ADMIN),
  validate(idParamSchema, 'params'),
  getReportPdf
);

// Catalog configuration (Admin) & read (Strictly OPD Doctor, Laboratory, System Admin — blocked for Receptionist)
router.get(
  '/catalog',
  authorizeRoles(ROLES.SYSTEM_ADMIN, ROLES.OPD_DOCTOR, ROLES.LABORATORY),
  getCatalog
);
router.post(
  '/catalog/categories',
  authorizeRoles(ROLES.SYSTEM_ADMIN),
  validate(createCategorySchema),
  postCategory
);
router.patch(
  '/catalog/categories/:id',
  authorizeRoles(ROLES.SYSTEM_ADMIN),
  validate(idParamSchema, 'params'),
  validate(updateCategorySchema),
  patchCategory
);
router.delete(
  '/catalog/categories/:id',
  authorizeRoles(ROLES.SYSTEM_ADMIN),
  validate(idParamSchema, 'params'),
  removeCategory
);
router.post(
  '/catalog/tests',
  authorizeRoles(ROLES.SYSTEM_ADMIN, ROLES.LABORATORY),
  validate(createTestTypeSchema),
  postTestType
);
router.patch(
  '/catalog/tests/:id',
  authorizeRoles(ROLES.SYSTEM_ADMIN, ROLES.LABORATORY),
  validate(idParamSchema, 'params'),
  validate(updateTestTypeSchema),
  patchTestType
);
router.get(
  '/catalog/tests/:id/history',
  authorizeRoles(ROLES.SYSTEM_ADMIN, ROLES.LABORATORY),
  validate(idParamSchema, 'params'),
  getTestTemplateHistory
);
router.delete(
  '/catalog/tests/:id',
  authorizeRoles(ROLES.SYSTEM_ADMIN),
  validate(idParamSchema, 'params'),
  removeTestType
);

export default router;
