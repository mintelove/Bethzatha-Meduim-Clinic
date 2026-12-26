import { Router } from 'express';
import { z } from 'zod';
import {
  authenticate,
  requirePasswordChangeCompleted,
} from '../middleware/auth.middleware.js';
import { authorizeRoles } from '../middleware/rbac.middleware.js';
import { CLINIC_ROLES } from '../config/constants.js';
import { validate } from '../middleware/validate.middleware.js';
import {
  getIncomingArrivals,
  getVisitLatestTransfer,
  patchAcknowledgeTransfer,
  postAcknowledgeVisitTransfers,
  getRecipientDirectory,
  postForwardTransfer,
} from '../controllers/transfer.controller.js';

const idSchema = z.object({ id: z.string().regex(/^[0-9a-fA-F]{24}$/) });
const visitIdSchema = z.object({ visitId: z.string().regex(/^[0-9a-fA-F]{24}$/) });
const forwardTransferSchema = z.object({
  visitId: z.string().regex(/^[0-9a-fA-F]{24}$/, 'Valid visitId is required.'),
  requestId: z.string().trim().max(64).optional().default(''),
  entityType: z.string().trim().max(60).optional().default('PatientVisit'),
  recipientMode: z.enum([
    'RETURN_TO_SENDER',
    'ALL_OPD',
    'ALL_LAB',
    'ALL_RADIOLOGY',
    'ALL_RECEPTION',
    'DEFAULT_ADMIN',
    'SPECIFIC_USER',
  ]),
  targetUserId: z.string().regex(/^[0-9a-fA-F]{24}$/).optional().nullable(),
  toDepartment: z.enum(['RECEPTION', 'OPD', 'LABORATORY', 'RADIOLOGY', 'ULTRASOUND', 'PHARMACY']).optional().nullable(),
  reason: z.string().trim().min(3, 'Routing reason is required.').max(300),
  priority: z.enum(['NORMAL', 'URGENT', 'EMERGENCY']).optional().default('NORMAL'),
  workflow: z.string().trim().max(40).optional().default('GENERAL_FORWARD'),
  targetRoute: z.string().trim().max(240).optional().default(''),
});

const router = Router();
router.use(authenticate, requirePasswordChangeCompleted, authorizeRoles(...CLINIC_ROLES));

router.get('/recipients', getRecipientDirectory);
router.post('/forward', validate(forwardTransferSchema), postForwardTransfer);
router.get('/arrivals', getIncomingArrivals);
router.get('/visit/:visitId', validate(visitIdSchema, 'params'), getVisitLatestTransfer);
router.patch('/:id/acknowledge', validate(idSchema, 'params'), patchAcknowledgeTransfer);
router.post('/acknowledge-visit/:visitId', validate(visitIdSchema, 'params'), postAcknowledgeVisitTransfers);

export default router;
