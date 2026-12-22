import { Router } from 'express';
import { CLINIC_ROLES, ROLES } from '../config/constants.js';
import {
  authenticate,
  requirePasswordChangeCompleted,
} from '../middleware/auth.middleware.js';
import { authorizeRoles } from '../middleware/rbac.middleware.js';
import { validate } from '../middleware/validate.middleware.js';
import {
  idParamSchema,
  registerPatientSchema,
  updatePatientSchema,
  searchPatientsQuerySchema,
  reactivatePatientCardSchema,
  qrLookupSchema,
} from '../validators/patient.validator.js';
import {
  getPatients,
  postPatient,
  getPatientById,
  getPatientRoleHistory,
  patchPatient,
  postReactivatePatientCard,
  getPatientQrCard,
  postQrLookup,
} from '../controllers/patient.controller.js';

const router = Router();

router.use(authenticate, requirePasswordChangeCompleted);

router.get(
  '/',
  authorizeRoles(...CLINIC_ROLES),
  validate(searchPatientsQuerySchema, 'query'),
  getPatients
);
router.post(
  '/qr-lookup',
  authorizeRoles(...CLINIC_ROLES),
  validate(qrLookupSchema),
  postQrLookup
);
router.post(
  '/',
  authorizeRoles(ROLES.RECEPTIONIST, ROLES.SYSTEM_ADMIN),
  validate(registerPatientSchema),
  postPatient
);
router.get(
  '/:id/history',
  authorizeRoles(...CLINIC_ROLES),
  validate(idParamSchema, 'params'),
  getPatientRoleHistory
);
router.get(
  '/:id',
  authorizeRoles(...CLINIC_ROLES),
  validate(idParamSchema, 'params'),
  getPatientById
);
router.patch(
  '/:id',
  authorizeRoles(ROLES.RECEPTIONIST, ROLES.SYSTEM_ADMIN),
  validate(idParamSchema, 'params'),
  validate(updatePatientSchema),
  patchPatient
);
router.post(
  '/:id/reactivate',
  authorizeRoles(ROLES.RECEPTIONIST, ROLES.SYSTEM_ADMIN),
  validate(idParamSchema, 'params'),
  validate(reactivatePatientCardSchema),
  postReactivatePatientCard
);
router.get(
  '/:id/qr-card',
  authorizeRoles(ROLES.RECEPTIONIST, ROLES.SYSTEM_ADMIN),
  validate(idParamSchema, 'params'),
  getPatientQrCard
);

export default router;
