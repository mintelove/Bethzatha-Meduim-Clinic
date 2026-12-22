import { Router } from 'express';
import {
  login,
  refresh,
  logout,
  changePassword,
  changeUsername,
  getMe,
  updatePreferences,
} from '../controllers/auth.controller.js';
import { validate } from '../middleware/validate.middleware.js';
import { loginLimiter } from '../middleware/rateLimit.middleware.js';
import {
  authenticate,
  authenticatePasswordChange,
} from '../middleware/auth.middleware.js';
import {
  loginSchema,
  changePasswordSchema,
  changeUsernameSchema,
  updatePreferencesSchema,
} from '../validators/auth.validator.js';

const router = Router();

router.post('/login', loginLimiter, validate(loginSchema), login);
router.post('/refresh', refresh);
router.post('/logout', authenticatePasswordChange, logout);
router.post(
  '/change-password',
  authenticatePasswordChange,
  validate(changePasswordSchema),
  changePassword
);
router.post(
  '/change-username',
  authenticate,
  validate(changeUsernameSchema),
  changeUsername
);
router.get('/me', authenticatePasswordChange, getMe);
router.patch(
  '/preferences',
  authenticate,
  validate(updatePreferencesSchema),
  updatePreferences
);

export default router;
