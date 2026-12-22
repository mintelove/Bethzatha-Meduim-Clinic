import { asyncHandler } from '../utils/asyncHandler.js';
import { sendSuccess } from '../utils/ApiResponse.js';
import {
  loginWithCredentials,
  refreshSessionToken,
  changeUserPassword,
  changeOwnUsername,
  updateUserPreferences,
  getRefreshCookieOptions,
} from '../services/auth.service.js';
import AuditLog from '../models/AuditLog.js';

const extractReqMeta = (req) => ({
  ip: req.ip,
  userAgent: req.get('user-agent') || '',
});

export const login = asyncHandler(async (req, res) => {
  const result = await loginWithCredentials(req.body, extractReqMeta(req));

  if (result.refreshToken) {
    res.cookie('refreshToken', result.refreshToken, getRefreshCookieOptions());
  }

  return sendSuccess(res, {
    message: result.mustChangePassword
      ? 'Password change required before accessing the clinic system.'
      : 'Login successful.',
    data: {
      user: result.user,
      accessToken: result.accessToken,
      mustChangePassword: result.mustChangePassword,
    },
  });
});

export const refresh = asyncHandler(async (req, res) => {
  const token = req.cookies?.refreshToken;
  const result = await refreshSessionToken(token);

  res.cookie('refreshToken', result.refreshToken, getRefreshCookieOptions());

  return sendSuccess(res, {
    message: 'Session refreshed.',
    data: {
      user: result.user,
      accessToken: result.accessToken,
    },
  });
});

export const logout = asyncHandler(async (req, res) => {
  if (req.user) {
    await AuditLog.create({
      actorId: req.user._id,
      actorUsernameSnapshot: req.user.username,
      actorRole: req.user.role,
      action: 'AUTH_LOGOUT',
      entityType: 'User',
      entityId: req.user._id.toString(),
      targetUserId: req.user._id,
      status: 'SUCCESS',
      ipAddress: req.ip,
      userAgent: req.get('user-agent') || '',
    });
  }

  res.clearCookie('refreshToken', {
    ...getRefreshCookieOptions(),
    maxAge: undefined,
  });

  return sendSuccess(res, { message: 'Logged out successfully.' });
});

export const changePassword = asyncHandler(async (req, res) => {
  const result = await changeUserPassword(
    {
      userId: req.user._id,
      currentPassword: req.body.currentPassword,
      newPassword: req.body.newPassword,
    },
    extractReqMeta(req)
  );

  res.cookie('refreshToken', result.refreshToken, getRefreshCookieOptions());

  return sendSuccess(res, {
    message: 'Password updated successfully.',
    data: {
      user: result.user,
      accessToken: result.accessToken,
      mustChangePassword: false,
    },
  });
});

export const changeUsername = asyncHandler(async (req, res) => {
  const result = await changeOwnUsername(
    {
      userId: req.user._id,
      currentPassword: req.body.currentPassword,
      newUsername: req.body.newUsername,
    },
    extractReqMeta(req)
  );

  return sendSuccess(res, {
    message: 'Username updated successfully.',
    data: { user: result.user },
  });
});

export const getMe = asyncHandler(async (req, res) => {
  return sendSuccess(res, {
    message: 'Current user profile retrieved.',
    data: {
      user: req.user.toJSON(),
    },
  });
});

export const updatePreferences = asyncHandler(async (req, res) => {
  const user = await updateUserPreferences({
    userId: req.user._id,
    ...req.body,
  });

  return sendSuccess(res, {
    message: 'Preferences updated.',
    data: { user },
  });
});
