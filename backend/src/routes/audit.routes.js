import { Router } from 'express';
import { ROLES } from '../config/constants.js';
import {
  authenticate,
  requirePasswordChangeCompleted,
} from '../middleware/auth.middleware.js';
import { authorizeRoles } from '../middleware/rbac.middleware.js';
import { validate } from '../middleware/validate.middleware.js';
import { listAuditLogsQuerySchema } from '../validators/user.validator.js';
import { getAuditLogs } from '../controllers/audit.controller.js';

const router = Router();

router.use(
  authenticate,
  requirePasswordChangeCompleted,
  authorizeRoles(ROLES.SYSTEM_ADMIN)
);

router.get('/', validate(listAuditLogsQuerySchema, 'query'), getAuditLogs);

export default router;
