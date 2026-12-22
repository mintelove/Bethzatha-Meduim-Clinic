import { Router } from 'express';
import { CLINIC_ROLES } from '../config/constants.js';
import {
  authenticate,
  requirePasswordChangeCompleted,
} from '../middleware/auth.middleware.js';
import { authorizeRoles } from '../middleware/rbac.middleware.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { sendSuccess } from '../utils/ApiResponse.js';
import { executeAdvancedSearch } from '../services/search.service.js';

const router = Router();

router.use(authenticate, requirePasswordChangeCompleted, authorizeRoles(...CLINIC_ROLES));

router.get(
  '/',
  asyncHandler(async (req, res) => {
    const data = await executeAdvancedSearch({
      q: req.query.q,
      entity: req.query.entity || 'PATIENTS',
      page: req.query.page || 1,
      limit: req.query.limit || 20,
      actor: req.user,
    });
    return sendSuccess(res, {
      message: 'Search results retrieved.',
      data: {
        entity: data.entity,
        items: data.items,
        allowedEntities: data.allowedEntities,
      },
      meta: data.meta,
    });
  })
);

export default router;
