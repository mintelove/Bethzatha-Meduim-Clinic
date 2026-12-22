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
  createVisitSchema,
  listVisitsQuerySchema,
  updateVisitStatusSchema,
  sendVisitToOpdSchema,
} from '../validators/patient.validator.js';
import {
  getVisits,
  postVisit,
  patchVisitStatus,
  postSendVisitToOpd,
} from '../controllers/patient.controller.js';

const router = Router();

router.use(authenticate, requirePasswordChangeCompleted);

router.get(
  '/',
  authorizeRoles(...CLINIC_ROLES),
  validate(listVisitsQuerySchema, 'query'),
  getVisits
);
router.post(
  '/',
  authorizeRoles(ROLES.RECEPTIONIST, ROLES.SYSTEM_ADMIN),
  validate(createVisitSchema),
  postVisit
);
router.patch(
  '/:id/status',
  authorizeRoles(ROLES.OPD_DOCTOR, ROLES.RECEPTIONIST, ROLES.SYSTEM_ADMIN),
  validate(idParamSchema, 'params'),
  validate(updateVisitStatusSchema),
  patchVisitStatus
);
router.post(
  '/:id/send-to-opd',
  authorizeRoles(ROLES.RECEPTIONIST, ROLES.SYSTEM_ADMIN),
  validate(idParamSchema, 'params'),
  validate(sendVisitToOpdSchema),
  postSendVisitToOpd
);

export default router;
