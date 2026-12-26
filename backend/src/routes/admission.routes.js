import { Router } from 'express';
import {
  authenticate,
  requirePasswordChangeCompleted,
} from '../middleware/auth.middleware.js';
import { authorizeRoles } from '../middleware/rbac.middleware.js';
import { ROLES } from '../config/constants.js';
import { validate } from '../middleware/validate.middleware.js';
import {
  idParamSchema,
  visitIdParamSchema,
  bedIdParamSchema,
  roomIdParamSchema,
  listRoomsQuerySchema,
  updateAdmissionPricingSchema,
  createRoomSchema,
  updateRoomSchema,
  createBedSchema,
  updateBedSchema,
  updateBedStatusSchema,
  createAdmissionSchema,
  extendAdmissionSchema,
  sendAdmissionForPaymentSchema,
  confirmDischargeSchema,
  adjustAdmissionRateSchema,
  listAdmissionsQuerySchema,
} from '../validators/admission.validator.js';
import {
  getPricingSettings,
  patchPricingSettings,
  getOverviewSummary,
  getRoomsAndBeds,
  postCreateRoom,
  patchUpdateRoom,
  deleteRoomById,
  postCreateBed,
  patchUpdateBed,
  deleteBedById,
  patchBedStatus,
  getAdmissions,
  getAdmissionsFinancialReport,
  getVisitAdmissions,
  getAdmissionById,
  postAdmitPatient,
  postExtendAdmission,
  postRecalculateAdmission,
  postSendAdmissionForPayment,
  postConfirmDischarge,
  patchAdjustAdmissionRate,
} from '../controllers/admission.controller.js';

const router = Router();
router.use(authenticate, requirePasswordChangeCompleted);

const ADMISSION_VIEW_ROLES = [
  ROLES.OPD_DOCTOR,
  ROLES.RECEPTIONIST,
  ROLES.SYSTEM_ADMIN,
  ROLES.DEVELOPER,
];
const ADMISSION_CLINICAL_ROLES = [
  ROLES.OPD_DOCTOR,
  ROLES.SYSTEM_ADMIN,
  ROLES.DEVELOPER,
];
const ADMISSION_ADMIN_ROLES = [ROLES.SYSTEM_ADMIN, ROLES.DEVELOPER];

router.get('/settings', authorizeRoles(...ADMISSION_VIEW_ROLES), getPricingSettings);
router.patch(
  '/pricing',
  authorizeRoles(...ADMISSION_ADMIN_ROLES),
  validate(updateAdmissionPricingSchema),
  patchPricingSettings
);
router.get('/overview', authorizeRoles(...ADMISSION_VIEW_ROLES), getOverviewSummary);
router.get(
  '/rooms',
  authorizeRoles(...ADMISSION_VIEW_ROLES),
  validate(listRoomsQuerySchema, 'query'),
  getRoomsAndBeds
);
router.post(
  '/rooms',
  authorizeRoles(...ADMISSION_ADMIN_ROLES),
  validate(createRoomSchema),
  postCreateRoom
);
router.patch(
  '/rooms/:roomId',
  authorizeRoles(...ADMISSION_ADMIN_ROLES),
  validate(roomIdParamSchema, 'params'),
  validate(updateRoomSchema),
  patchUpdateRoom
);
router.delete(
  '/rooms/:roomId',
  authorizeRoles(...ADMISSION_ADMIN_ROLES),
  validate(roomIdParamSchema, 'params'),
  deleteRoomById
);
router.post(
  '/beds',
  authorizeRoles(...ADMISSION_ADMIN_ROLES),
  validate(createBedSchema),
  postCreateBed
);
router.patch(
  '/beds/:bedId',
  authorizeRoles(...ADMISSION_ADMIN_ROLES),
  validate(bedIdParamSchema, 'params'),
  validate(updateBedSchema),
  patchUpdateBed
);
router.delete(
  '/beds/:bedId',
  authorizeRoles(...ADMISSION_ADMIN_ROLES),
  validate(bedIdParamSchema, 'params'),
  deleteBedById
);
router.patch(
  '/beds/:bedId/status',
  authorizeRoles(...ADMISSION_CLINICAL_ROLES),
  validate(bedIdParamSchema, 'params'),
  validate(updateBedStatusSchema),
  patchBedStatus
);

router.get(
  '/report',
  authorizeRoles(...ADMISSION_ADMIN_ROLES),
  validate(listAdmissionsQuerySchema, 'query'),
  getAdmissionsFinancialReport
);
router.get(
  '/',
  authorizeRoles(...ADMISSION_VIEW_ROLES),
  validate(listAdmissionsQuerySchema, 'query'),
  getAdmissions
);
router.get(
  '/visit/:visitId',
  authorizeRoles(...ADMISSION_VIEW_ROLES),
  validate(visitIdParamSchema, 'params'),
  getVisitAdmissions
);
router.get(
  '/:id',
  authorizeRoles(...ADMISSION_VIEW_ROLES),
  validate(idParamSchema, 'params'),
  getAdmissionById
);

router.post(
  '/',
  authorizeRoles(...ADMISSION_CLINICAL_ROLES),
  validate(createAdmissionSchema),
  postAdmitPatient
);
router.post(
  '/:id/extend',
  authorizeRoles(...ADMISSION_CLINICAL_ROLES),
  validate(idParamSchema, 'params'),
  validate(extendAdmissionSchema),
  postExtendAdmission
);
router.post(
  '/:id/recalculate',
  authorizeRoles(...ADMISSION_CLINICAL_ROLES),
  validate(idParamSchema, 'params'),
  postRecalculateAdmission
);
router.post(
  '/:id/send-to-reception',
  authorizeRoles(...ADMISSION_CLINICAL_ROLES),
  validate(idParamSchema, 'params'),
  validate(sendAdmissionForPaymentSchema),
  postSendAdmissionForPayment
);
router.post(
  '/:id/discharge',
  authorizeRoles(...ADMISSION_VIEW_ROLES),
  validate(idParamSchema, 'params'),
  validate(confirmDischargeSchema),
  postConfirmDischarge
);
router.patch(
  '/:id/rate-correction',
  authorizeRoles(...ADMISSION_ADMIN_ROLES),
  validate(idParamSchema, 'params'),
  validate(adjustAdmissionRateSchema),
  patchAdjustAdmissionRate
);

export default router;
