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
} from '../controllers/transfer.controller.js';

const idSchema = z.object({ id: z.string().regex(/^[0-9a-fA-F]{24}$/) });
const visitIdSchema = z.object({ visitId: z.string().regex(/^[0-9a-fA-F]{24}$/) });

const router = Router();
router.use(authenticate, requirePasswordChangeCompleted, authorizeRoles(...CLINIC_ROLES));

router.get('/arrivals', getIncomingArrivals);
router.get('/visit/:visitId', validate(visitIdSchema, 'params'), getVisitLatestTransfer);
router.patch('/:id/acknowledge', validate(idSchema, 'params'), patchAcknowledgeTransfer);
router.post('/acknowledge-visit/:visitId', validate(visitIdSchema, 'params'), postAcknowledgeVisitTransfers);

export default router;
