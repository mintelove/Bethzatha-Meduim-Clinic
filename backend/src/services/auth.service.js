import argon2 from 'argon2';
import jwt from 'jsonwebtoken';
import User from '../models/User.js';
import AuditLog from '../models/AuditLog.js';
import { env } from '../config/env.js';
import { TOKEN_SCOPES } from '../config/constants.js';
import { ApiError } from '../utils/ApiError.js';

const MAX_FAILED_ATTEMPTS = 5;
const LOCK_DURATION_MS = 15 * 60 * 1000;

const signAccessToken = (user) => {
  const scope = user.mustChangePassword
    ? TOKEN_SCOPES.PASSWORD_CHANGE_ONLY
    : TOKEN_SCOPES.FULL_ACCESS;

  return jwt.sign(
    {
      sub: user._id.toString(),
      role: user.role,
      tokenVersion: user.tokenVersion,
      scope,
    },
    env.jwtAccessSecret,
    {
      expiresIn: user.mustChangePassword ? '10m' : env.jwtAccessExpiresIn,
    }
  );
};

const signRefreshToken = (user) =>
  jwt.sign(
    {
      sub: user._id.toString(),
      tokenVersion: user.tokenVersion,
      type: 'refresh',
    },
    env.jwtRefreshSecret,
    { expiresIn: env.jwtRefreshExpiresIn }
  );

export const getRefreshCookieOptions = () => ({
  httpOnly: true,
  secure: env.nodeEnv === 'production' || env.cookieSameSite === 'none',
  sameSite: env.cookieSameSite,
  path: '/api/v1/auth',
  maxAge: 7 * 24 * 60 * 60 * 1000,
});

const writeAuthAudit = async ({ user, usernameAttempt, action, status, reqMeta, metadata = {} }) => {
  await AuditLog.create({
    actorId: user?._id || null,
    actorUsernameSnapshot: user?.username || usernameAttempt || 'UNKNOWN',
    actorRole: user?.role || 'ANONYMOUS',
    action,
    entityType: 'User',
    entityId: user?._id?.toString() || null,
    targetUserId: user?._id || null,
    status,
    metadata,
    ipAddress: reqMeta?.ip || null,
    userAgent: reqMeta?.userAgent || null,
  });
};

export const loginWithCredentials = async ({ username, password }, reqMeta = {}) => {
  const normalized = username.trim().toLowerCase();
  const user = await User.findOne({ usernameNormalized: normalized }).select('+passwordHash');

  if (!user) {
    await writeAuthAudit({
      usernameAttempt: username,
      action: 'AUTH_LOGIN_FAILED',
      status: 'FAILURE',
      reqMeta,
      metadata: { reason: 'USER_NOT_FOUND' },
    });
    throw new ApiError(401, 'INVALID_CREDENTIALS', 'Invalid username or password.');
  }

  if (!user.isActive) {
    await writeAuthAudit({
      user,
      action: 'AUTH_LOGIN_BLOCKED_INACTIVE',
      status: 'FAILURE',
      reqMeta,
    });
    throw new ApiError(403, 'ACCOUNT_DEACTIVATED', 'Account is deactivated. Contact administrator.');
  }

  if (user.lockUntil && user.lockUntil > new Date()) {
    throw new ApiError(
      423,
      'ACCOUNT_TEMPORARILY_LOCKED',
      'Account is temporarily locked due to multiple failed login attempts.'
    );
  }

  const validPassword = await argon2.verify(user.passwordHash, password);
  if (!validPassword) {
    user.failedLoginAttempts += 1;
    if (user.failedLoginAttempts >= MAX_FAILED_ATTEMPTS) {
      user.lockUntil = new Date(Date.now() + LOCK_DURATION_MS);
    }
    await user.save();

    await writeAuthAudit({
      user,
      action: 'AUTH_LOGIN_FAILED',
      status: 'FAILURE',
      reqMeta,
      metadata: { failedAttempts: user.failedLoginAttempts },
    });
    throw new ApiError(401, 'INVALID_CREDENTIALS', 'Invalid username or password.');
  }

  user.failedLoginAttempts = 0;
  user.lockUntil = null;
  user.lastLoginAt = new Date();
  await user.save();

  const accessToken = signAccessToken(user);
  const refreshToken = user.mustChangePassword ? null : signRefreshToken(user);

  await writeAuthAudit({
    user,
    action: 'AUTH_LOGIN_SUCCESS',
    status: 'SUCCESS',
    reqMeta,
    metadata: { mustChangePassword: user.mustChangePassword },
  });

  return {
    user: user.toJSON(),
    accessToken,
    refreshToken,
    mustChangePassword: user.mustChangePassword,
  };
};

export const refreshSessionToken = async (refreshToken) => {
  if (!refreshToken) {
    throw new ApiError(401, 'REFRESH_TOKEN_MISSING', 'Refresh token is missing.');
  }

  let decoded;
  try {
    decoded = jwt.verify(refreshToken, env.jwtRefreshSecret);
  } catch {
    throw new ApiError(401, 'REFRESH_TOKEN_INVALID', 'Refresh token is invalid or expired.');
  }

  if (decoded.type !== 'refresh') {
    throw new ApiError(401, 'REFRESH_TOKEN_INVALID', 'Invalid token type.');
  }

  const user = await User.findById(decoded.sub);
  if (!user || !user.isActive || user.mustChangePassword || user.tokenVersion !== decoded.tokenVersion) {
    throw new ApiError(401, 'SESSION_REVOKED', 'Session is no longer valid.');
  }

  return {
    user: user.toJSON(),
    accessToken: signAccessToken(user),
    refreshToken: signRefreshToken(user),
  };
};

export const changeUserPassword = async ({ userId, currentPassword, newPassword }, reqMeta = {}) => {
  if (currentPassword === newPassword) {
    throw new ApiError(
      400,
      'PASSWORD_UNCHANGED',
      'New password must be different from current password.'
    );
  }

  const user = await User.findById(userId).select('+passwordHash');
  if (!user) {
    throw new ApiError(404, 'USER_NOT_FOUND', 'User not found.');
  }

  const validCurrent = await argon2.verify(user.passwordHash, currentPassword);
  if (!validCurrent) {
    throw new ApiError(400, 'INVALID_CURRENT_PASSWORD', 'Current password is incorrect.');
  }

  user.passwordHash = await argon2.hash(newPassword, { type: argon2.argon2id });
  user.mustChangePassword = false;
  user.passwordChangedAt = new Date();
  user.tokenVersion += 1;
  user.failedLoginAttempts = 0;
  user.lockUntil = null;
  await user.save();

  await writeAuthAudit({
    user,
    action: 'AUTH_PASSWORD_CHANGED',
    status: 'SUCCESS',
    reqMeta,
  });

  return {
    user: user.toJSON(),
    accessToken: signAccessToken(user),
    refreshToken: signRefreshToken(user),
  };
};

export const changeOwnUsername = async ({ userId, currentPassword, newUsername }, reqMeta = {}) => {
  const cleaned = String(newUsername || '').trim();
  const normalized = cleaned.toLowerCase();

  const user = await User.findById(userId).select('+passwordHash');
  if (!user) {
    throw new ApiError(404, 'USER_NOT_FOUND', 'User not found.');
  }

  const validCurrent = await argon2.verify(user.passwordHash, currentPassword);
  if (!validCurrent) {
    throw new ApiError(400, 'INVALID_CURRENT_PASSWORD', 'Current password is incorrect.');
  }

  if (normalized === user.usernameNormalized && cleaned === user.username) {
    throw new ApiError(400, 'USERNAME_UNCHANGED', 'New username must be different from your current username.');
  }

  const conflict = await User.findOne({
    usernameNormalized: normalized,
    _id: { $ne: user._id },
  }).lean();
  if (conflict) {
    throw new ApiError(409, 'USERNAME_TAKEN', `Username "${cleaned}" is already in use.`);
  }

  const previousUsername = user.username;
  user.username = cleaned;
  user.usernameNormalized = normalized;
  user.updatedBy = user._id;
  await user.save();

  await writeAuthAudit({
    user,
    action: 'AUTH_USERNAME_CHANGED',
    status: 'SUCCESS',
    reqMeta,
    metadata: { previousUsername, newUsername: cleaned },
  });

  return { user: user.toJSON() };
};

export const updateUserPreferences = async ({ userId, preferredLanguage, preferredTheme }) => {
  const updates = {};
  if (preferredLanguage !== undefined) updates.preferredLanguage = preferredLanguage;
  if (preferredTheme !== undefined) updates.preferredTheme = preferredTheme;

  const user = await User.findByIdAndUpdate(userId, updates, {
    new: true,
    runValidators: true,
  });

  if (!user) {
    throw new ApiError(404, 'USER_NOT_FOUND', 'User not found.');
  }

  return user.toJSON();
};
