import { Router } from 'express';
import { ROLES } from '../config/constants.js';
import {
  authenticate,
  requirePasswordChangeCompleted,
} from '../middleware/auth.middleware.js';
import { authorizeRoles } from '../middleware/rbac.middleware.js';
import { validate } from '../middleware/validate.middleware.js';
import { stockOverviewQuerySchema } from '../validators/billing.validator.js';
import { getStockOverview } from '../controllers/billing.controller.js';

const router = Router();

router.use(
  authenticate,
  requirePasswordChangeCompleted,
  authorizeRoles(ROLES.RECEPTIONIST, ROLES.SYSTEM_ADMIN, ROLES.OPD_DOCTOR)
);

router.get(
  '/overview',
  validate(stockOverviewQuerySchema, 'query'),
  getStockOverview
);

export default router;
