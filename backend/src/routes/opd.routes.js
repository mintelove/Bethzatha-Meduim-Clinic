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
  visitIdParamSchema,
  draftSectionParamSchema,
  saveWorkspaceDraftSchema,
  patientIdParamSchema,
  startConsultationFromHistorySchema,
  vitalSignsSchema,
  allergySchema,
  consultationSchema,
  amendConsultationSchema,
  createLabRequestSchema,
  createUltrasoundRequestSchema,
  cancelUltrasoundRequestSchema,
  listUltrasoundRequestsQuerySchema,
  createPrescriptionSchema,
  savePrescriptionDraftSchema,
  manualDigitalDraftSchema,
  approveSendManualRxSchema,
  issueManualPatientCopySchema,
  respondAlternativeSchema,
  returnForPaymentSchema,
  createUltrasoundReportSchema,
  updateUltrasoundReportSchema,
  amendUltrasoundReportSchema,
  listUltrasoundQuerySchema,
} from '../validators/opd.validator.js';
import {
  getOpdDashboard,
  getQueue,
  getVisitById,
  postAcceptVisit,
  postStartConsultationForPatient,
  getPatientClinicalHistory,
  postVitalSigns,
  postAllergy,
  postConsultation,
  postAmendConsultation,
  postCompleteVisit,
  getCatalog,
  postLabRequest,
  getVisitLabResults,
  getRecentLabReports,
  getLabReportsList,
  getMedicalHistoryList,
  postUltrasoundRequest,
  getUltrasoundRequests,
  postStartUltrasoundRequest,
  postCancelUltrasoundRequest,
  postPrescription,
  getPrescriptionDraft,
  postPrescriptionDraft,
  postManualDigitalDraft,
  postApproveSendManualRx,
  postManualPatientCopyRx,
  postRespondAlternativeRx,
  getPrescriptionHistory,
  getWorkspaceDraft,
  putWorkspaceDraft,
  deleteWorkspaceDraftSection,
  getPrescriptions,
  getPrescriptionPdf,
  postReturnVisitForPayment,
  getUltrasoundTypes,
  getOpdUltrasoundTemplates,
  getOpdUltrasoundTemplate,
  getUltrasoundReports,
  getUltrasoundReport,
  postUltrasoundReport,
  patchUltrasoundReport,
  postAmendUltrasoundReport,
  getUltrasoundReportPdf,
} from '../controllers/opd.controller.js';

const router = Router();

router.use(authenticate, requirePasswordChangeCompleted);

router.get(
  '/dashboard',
  authorizeRoles(ROLES.OPD_DOCTOR, ROLES.SYSTEM_ADMIN),
  getOpdDashboard
);
router.get(
  '/queue',
  authorizeRoles(ROLES.OPD_DOCTOR, ROLES.SYSTEM_ADMIN),
  getQueue
);
router.get(
  '/visits/:visitId',
  authorizeRoles(ROLES.OPD_DOCTOR, ROLES.SYSTEM_ADMIN),
  validate(visitIdParamSchema, 'params'),
  getVisitById
);
router.post(
  '/visits/:visitId/accept',
  authorizeRoles(ROLES.OPD_DOCTOR, ROLES.SYSTEM_ADMIN),
  validate(visitIdParamSchema, 'params'),
  postAcceptVisit
);
router.get(
  '/patients/:patientId/profile',
  authorizeRoles(ROLES.OPD_DOCTOR, ROLES.SYSTEM_ADMIN),
  validate(patientIdParamSchema, 'params'),
  getPatientClinicalHistory
);
router.post(
  '/patients/:patientId/start-consultation',
  authorizeRoles(ROLES.OPD_DOCTOR, ROLES.SYSTEM_ADMIN),
  validate(patientIdParamSchema, 'params'),
  validate(startConsultationFromHistorySchema),
  postStartConsultationForPatient
);
router.post(
  '/patients/:patientId/allergies',
  authorizeRoles(ROLES.OPD_DOCTOR, ROLES.SYSTEM_ADMIN),
  validate(patientIdParamSchema, 'params'),
  validate(allergySchema),
  postAllergy
);
router.post(
  '/visits/:visitId/vitals',
  authorizeRoles(ROLES.OPD_DOCTOR, ROLES.SYSTEM_ADMIN),
  validate(visitIdParamSchema, 'params'),
  validate(vitalSignsSchema),
  postVitalSigns
);
router.post(
  '/visits/:visitId/consultation',
  authorizeRoles(ROLES.OPD_DOCTOR, ROLES.SYSTEM_ADMIN),
  validate(visitIdParamSchema, 'params'),
  validate(consultationSchema),
  postConsultation
);
router.post(
  '/visits/:visitId/consultation/amend',
  authorizeRoles(ROLES.OPD_DOCTOR, ROLES.SYSTEM_ADMIN),
  validate(visitIdParamSchema, 'params'),
  validate(amendConsultationSchema),
  postAmendConsultation
);
router.post(
  '/visits/:visitId/complete',
  authorizeRoles(ROLES.OPD_DOCTOR, ROLES.SYSTEM_ADMIN),
  validate(visitIdParamSchema, 'params'),
  postCompleteVisit
);
router.post(
  '/visits/:visitId/return-for-payment',
  authorizeRoles(ROLES.OPD_DOCTOR, ROLES.SYSTEM_ADMIN),
  validate(visitIdParamSchema, 'params'),
  validate(returnForPaymentSchema),
  postReturnVisitForPayment
);
router.get(
  '/lab-catalog',
  authorizeRoles(ROLES.OPD_DOCTOR, ROLES.LABORATORY, ROLES.SYSTEM_ADMIN),
  getCatalog
);
router.post(
  '/lab-requests',
  authorizeRoles(ROLES.OPD_DOCTOR, ROLES.SYSTEM_ADMIN),
  validate(createLabRequestSchema),
  postLabRequest
);
router.get(
  '/visits/:visitId/lab-results',
  authorizeRoles(ROLES.OPD_DOCTOR, ROLES.LABORATORY, ROLES.SYSTEM_ADMIN),
  validate(visitIdParamSchema, 'params'),
  getVisitLabResults
);
router.get(
  '/lab-results/recent',
  authorizeRoles(ROLES.OPD_DOCTOR, ROLES.SYSTEM_ADMIN),
  getRecentLabReports
);
router.get(
  '/lab-reports',
  authorizeRoles(ROLES.OPD_DOCTOR, ROLES.SYSTEM_ADMIN),
  getLabReportsList
);
router.get(
  '/medical-history',
  authorizeRoles(ROLES.OPD_DOCTOR, ROLES.SYSTEM_ADMIN),
  getMedicalHistoryList
);
router.get(
  '/ultrasound-requests',
  authorizeRoles(ROLES.OPD_DOCTOR, ROLES.SYSTEM_ADMIN, ROLES.RECEPTIONIST),
  validate(listUltrasoundRequestsQuerySchema, 'query'),
  getUltrasoundRequests
);
router.post(
  '/ultrasound-requests',
  authorizeRoles(ROLES.OPD_DOCTOR, ROLES.SYSTEM_ADMIN),
  validate(createUltrasoundRequestSchema),
  postUltrasoundRequest
);
router.post(
  '/ultrasound-requests/:id/start',
  authorizeRoles(ROLES.SYSTEM_ADMIN, ROLES.OPD_DOCTOR),
  validate(idParamSchema, 'params'),
  postStartUltrasoundRequest
);
router.post(
  '/ultrasound-requests/:id/cancel',
  authorizeRoles(ROLES.OPD_DOCTOR, ROLES.SYSTEM_ADMIN),
  validate(idParamSchema, 'params'),
  validate(cancelUltrasoundRequestSchema),
  postCancelUltrasoundRequest
);
router.post(
  '/prescriptions',
  authorizeRoles(ROLES.OPD_DOCTOR, ROLES.SYSTEM_ADMIN),
  validate(createPrescriptionSchema),
  postPrescription
);
router.post(
  '/prescriptions/draft',
  authorizeRoles(ROLES.OPD_DOCTOR, ROLES.SYSTEM_ADMIN),
  validate(savePrescriptionDraftSchema),
  postPrescriptionDraft
);
router.get(
  '/visits/:visitId/prescription-draft',
  authorizeRoles(ROLES.OPD_DOCTOR, ROLES.SYSTEM_ADMIN),
  validate(visitIdParamSchema, 'params'),
  getPrescriptionDraft
);
router.get(
  '/visits/:visitId/draft',
  authorizeRoles(ROLES.OPD_DOCTOR, ROLES.SYSTEM_ADMIN),
  validate(visitIdParamSchema, 'params'),
  getWorkspaceDraft
);
router.put(
  '/visits/:visitId/draft',
  authorizeRoles(ROLES.OPD_DOCTOR, ROLES.SYSTEM_ADMIN),
  validate(visitIdParamSchema, 'params'),
  validate(saveWorkspaceDraftSchema),
  putWorkspaceDraft
);
router.delete(
  '/visits/:visitId/draft/:section',
  authorizeRoles(ROLES.OPD_DOCTOR, ROLES.SYSTEM_ADMIN),
  validate(draftSectionParamSchema, 'params'),
  deleteWorkspaceDraftSection
);
router.get(
  '/prescriptions',
  authorizeRoles(ROLES.OPD_DOCTOR, ROLES.RECEPTIONIST, ROLES.SYSTEM_ADMIN),
  getPrescriptions
);
router.get(
  '/prescriptions/:id/pdf',
  authorizeRoles(ROLES.OPD_DOCTOR, ROLES.RECEPTIONIST, ROLES.SYSTEM_ADMIN),
  validate(idParamSchema, 'params'),
  getPrescriptionPdf
);
router.post(
  '/prescriptions/manual-digital/draft',
  authorizeRoles(ROLES.OPD_DOCTOR, ROLES.SYSTEM_ADMIN),
  validate(manualDigitalDraftSchema),
  postManualDigitalDraft
);
router.post(
  '/prescriptions/manual-digital/approve-send',
  authorizeRoles(ROLES.OPD_DOCTOR, ROLES.SYSTEM_ADMIN),
  validate(approveSendManualRxSchema),
  postApproveSendManualRx
);
router.post(
  '/prescriptions/manual-digital/patient-copy',
  authorizeRoles(ROLES.OPD_DOCTOR, ROLES.SYSTEM_ADMIN),
  validate(issueManualPatientCopySchema),
  postManualPatientCopyRx
);
router.post(
  '/prescriptions/:id/respond-alternative',
  authorizeRoles(ROLES.OPD_DOCTOR, ROLES.SYSTEM_ADMIN),
  validate(idParamSchema, 'params'),
  validate(respondAlternativeSchema),
  postRespondAlternativeRx
);
router.get(
  '/prescriptions/:id/history',
  authorizeRoles(ROLES.OPD_DOCTOR, ROLES.RECEPTIONIST, ROLES.SYSTEM_ADMIN),
  validate(idParamSchema, 'params'),
  getPrescriptionHistory
);

// Dedicated OPD Ultrasound Examination Endpoints
router.get(
  '/ultrasound/types',
  authorizeRoles(ROLES.OPD_DOCTOR, ROLES.SYSTEM_ADMIN),
  getUltrasoundTypes
);
router.get(
  '/ultrasound/templates',
  authorizeRoles(ROLES.OPD_DOCTOR, ROLES.SYSTEM_ADMIN),
  getOpdUltrasoundTemplates
);
router.get(
  '/ultrasound/templates/:id',
  authorizeRoles(ROLES.OPD_DOCTOR, ROLES.SYSTEM_ADMIN),
  validate(idParamSchema, 'params'),
  getOpdUltrasoundTemplate
);
router.get(
  '/ultrasound',
  authorizeRoles(ROLES.OPD_DOCTOR, ROLES.SYSTEM_ADMIN),
  validate(listUltrasoundQuerySchema, 'query'),
  getUltrasoundReports
);
router.post(
  '/ultrasound',
  authorizeRoles(ROLES.OPD_DOCTOR, ROLES.SYSTEM_ADMIN),
  validate(createUltrasoundReportSchema),
  postUltrasoundReport
);
router.get(
  '/ultrasound/:id',
  authorizeRoles(ROLES.OPD_DOCTOR, ROLES.SYSTEM_ADMIN),
  validate(idParamSchema, 'params'),
  getUltrasoundReport
);
router.patch(
  '/ultrasound/:id',
  authorizeRoles(ROLES.OPD_DOCTOR, ROLES.SYSTEM_ADMIN),
  validate(idParamSchema, 'params'),
  validate(updateUltrasoundReportSchema),
  patchUltrasoundReport
);
router.post(
  '/ultrasound/:id/amend',
  authorizeRoles(ROLES.OPD_DOCTOR, ROLES.SYSTEM_ADMIN),
  validate(idParamSchema, 'params'),
  validate(amendUltrasoundReportSchema),
  postAmendUltrasoundReport
);
router.get(
  '/ultrasound/:id/pdf',
  authorizeRoles(ROLES.OPD_DOCTOR, ROLES.SYSTEM_ADMIN),
  validate(idParamSchema, 'params'),
  getUltrasoundReportPdf
);

export default router;
