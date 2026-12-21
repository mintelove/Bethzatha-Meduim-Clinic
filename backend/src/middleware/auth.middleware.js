import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import { TOKEN_SCOPES } from '../config/constants.js';
import User from '../models/User.js';
import { ApiError } from '../utils/ApiError.js';
import { asyncHandler } from '../utils/asyncHandler.js';

const verifyAccessToken = async (req, { allowPasswordChangeOnly = false } = {}) => {
  const authHeader = req.headers.authorization || '';
  const token = authHeader.startsWith('Bearer ')
    ? authHeader.slice(7).trim()
    : null;

  if (!token) {
    throw new ApiError(401, 'AUTH_REQUIRED', 'Authentication token is required.');
  }

  let decoded;
  try {
    decoded = jwt.verify(token, env.jwtAccessSecret);
  } catch {
    throw new ApiError(401, 'AUTH_INVALID_TOKEN', 'Session expired or token invalid.');
  }

  const user = await User.findById(decoded.sub);
  if (!user) {
    throw new ApiError(401, 'AUTH_USER_NOT_FOUND', 'User account no longer exists.');
  }
  if (!user.isActive) {
    throw new ApiError(403, 'ACCOUNT_DEACTIVATED', 'Account is deactivated. Contact administrator.');
  }
  if (user.tokenVersion !== decoded.tokenVersion) {
    throw new ApiError(401, 'SESSION_REVOKED', 'Session has been revoked. Please log in again.');
  }

  if (
    !allowPasswordChangeOnly &&
    (user.mustChangePassword || decoded.scope === TOKEN_SCOPES.PASSWORD_CHANGE_ONLY)
  ) {
    throw new ApiError(
      403,
      'FORCE_PASSWORD_CHANGE_REQUIRED',
      'Initial or reset password must be changed before accessing the system.'
    );
  }

  req.user = user;
  req.tokenScope = decoded.scope;
};

export const authenticate = asyncHandler(async (req, _res, next) => {
  await verifyAccessToken(req, { allowPasswordChangeOnly: false });
  next();
});

export const authenticatePasswordChange = asyncHandler(async (req, _res, next) => {
  await verifyAccessToken(req, { allowPasswordChangeOnly: true });
  next();
});

export const requirePasswordChangeCompleted = (req, _res, next) => {
  if (
    !req.user ||
    req.user.mustChangePassword ||
    req.tokenScope === TOKEN_SCOPES.PASSWORD_CHANGE_ONLY
  ) {
    return next(
      new ApiError(
        403,
        'FORCE_PASSWORD_CHANGE_REQUIRED',
        'Initial or reset password must be changed before accessing the system.'
      )
    );
  }
  return next();
};
