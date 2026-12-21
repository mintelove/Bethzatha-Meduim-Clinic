import { Router } from 'express';
import { ROLES } from '../config/constants.js';
import {
  authenticate,
  requirePasswordChangeCompleted,
} from '../middleware/auth.middleware.js';
import { authorizeRoles } from '../middleware/rbac.middleware.js';
import { validate } from '../middleware/validate.middleware.js';
import {
  userIdParamSchema,
  listUsersQuerySchema,
  createUserSchema,
  updateUserSchema,
  renameUsernameSchema,
  updateUserStatusSchema,
  resetPasswordSchema,
} from '../validators/user.validator.js';
import {
  getUsers,
  getUserById,
  postUser,
  patchUser,
  patchUserRename,
  patchUserStatus,
  postUserResetPassword,
} from '../controllers/user.controller.js';

const router = Router();

router.use(
  authenticate,
  requirePasswordChangeCompleted,
  authorizeRoles(ROLES.SYSTEM_ADMIN)
);

router.get('/', validate(listUsersQuerySchema, 'query'), getUsers);
router.get('/:id', validate(userIdParamSchema, 'params'), getUserById);
router.post('/', validate(createUserSchema), postUser);
router.patch(
  '/:id',
  validate(userIdParamSchema, 'params'),
  validate(updateUserSchema),
  patchUser
);
router.patch(
  '/:id/rename',
  validate(userIdParamSchema, 'params'),
  validate(renameUsernameSchema),
  patchUserRename
);
router.patch(
  '/:id/status',
  validate(userIdParamSchema, 'params'),
  validate(updateUserStatusSchema),
  patchUserStatus
);
router.post(
  '/:id/reset-password',
  validate(userIdParamSchema, 'params'),
  validate(resetPasswordSchema),
  postUserResetPassword
);

export default router;
