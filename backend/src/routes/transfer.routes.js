import { Router } from 'express';
import { z } from 'zod';
import {
  authenticate,
  requirePasswordChangeCompleted,
} from '../middleware/auth.middleware.js';
import { authorizeRoles } from '../middleware/rbac.middleware.js';
import { ALL_ROLES } from '../config/constants.js';
import { validate } from '../middleware/validate.middleware.js';
import {
  getIncomingArrivals,
  patchAcknowledgeTransfer,
  postAcknowledgeVisitTransfers,
} from '../controllers/transfer.controller.js';

const idSchema = z.object({ id: z.string().regex(/^[0-9a-fA-F]{24}$/) });
const visitIdSchema = z.object({ visitId: z.string().regex(/^[0-9a-fA-F]{24}$/) });

const router = Router();
router.use(authenticate, requirePasswordChangeCompleted, authorizeRoles(...ALL_ROLES));

router.get('/arrivals', getIncomingArrivals);
router.patch('/:id/acknowledge', validate(idSchema, 'params'), patchAcknowledgeTransfer);
router.post('/acknowledge-visit/:visitId', validate(visitIdSchema, 'params'), postAcknowledgeVisitTransfers);

export default router;
