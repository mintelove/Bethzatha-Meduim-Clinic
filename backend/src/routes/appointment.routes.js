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
  createAppointmentSchema,
  updateAppointmentSchema,
  listAppointmentsQuerySchema,
  checkInAppointmentSchema,
  startAppointmentConsultationSchema,
} from '../validators/appointment.validator.js';
import {
  getAppointments,
  postAppointment,
  patchAppointment,
  postCheckInAppointment,
  postStartAppointmentConsultation,
  postDispatchReminders,
  getSmsStatus,
  postTestSms,
} from '../controllers/appointment.controller.js';

const router = Router();

router.use(authenticate, requirePasswordChangeCompleted);

router.get(
  '/',
  authorizeRoles(ROLES.RECEPTIONIST, ROLES.OPD_DOCTOR, ROLES.SYSTEM_ADMIN),
  validate(listAppointmentsQuerySchema, 'query'),
  getAppointments
);
router.post(
  '/',
  authorizeRoles(ROLES.RECEPTIONIST, ROLES.OPD_DOCTOR, ROLES.SYSTEM_ADMIN),
  validate(createAppointmentSchema),
  postAppointment
);
router.patch(
  '/:id',
  authorizeRoles(ROLES.RECEPTIONIST, ROLES.OPD_DOCTOR, ROLES.SYSTEM_ADMIN),
  validate(idParamSchema, 'params'),
  validate(updateAppointmentSchema),
  patchAppointment
);
router.post(
  '/:id/check-in',
  authorizeRoles(ROLES.RECEPTIONIST, ROLES.SYSTEM_ADMIN),
  validate(idParamSchema, 'params'),
  validate(checkInAppointmentSchema),
  postCheckInAppointment
);
router.post(
  '/:id/start-consultation',
  authorizeRoles(ROLES.OPD_DOCTOR, ROLES.SYSTEM_ADMIN),
  validate(idParamSchema, 'params'),
  validate(startAppointmentConsultationSchema),
  postStartAppointmentConsultation
);
router.post(
  '/reminders/dispatch',
  authorizeRoles(ROLES.RECEPTIONIST, ROLES.SYSTEM_ADMIN),
  postDispatchReminders
);
router.get(
  '/sms/status',
  authorizeRoles(ROLES.RECEPTIONIST, ROLES.SYSTEM_ADMIN),
  getSmsStatus
);
router.post(
  '/sms/send',
  authorizeRoles(ROLES.SYSTEM_ADMIN),
  postTestSms
);

export default router;
