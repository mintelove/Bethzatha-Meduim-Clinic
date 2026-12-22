import { ROLES } from '../config/constants.js';
import { ApiError } from '../utils/ApiError.js';

/**
 * Grants DEVELOPER full Admin functional privileges on routes allowing SYSTEM_ADMIN,
 * while preserving the distinct DEVELOPER role identity for auditing and isolation.
 */
export const authorizeRoles = (...allowedRoles) => (req, _res, next) => {
  if (!req.user) {
    return next(new ApiError(401, 'AUTH_REQUIRED', 'Authentication required.'));
  }

  const effectiveAllowed =
    allowedRoles.includes(ROLES.SYSTEM_ADMIN) && !allowedRoles.includes(ROLES.DEVELOPER)
      ? [...allowedRoles, ROLES.DEVELOPER]
      : allowedRoles;

  if (!effectiveAllowed.includes(req.user.role)) {
    return next(
      new ApiError(
        403,
        'FORBIDDEN_ROLE',
        'You do not have permission to perform this action.'
      )
    );
  }

  return next();
};

/**
 * Strict role check without Admin-equivalence expansion (e.g. Developer-only routes
 * that must never be accessible or discoverable by Default Admin).
 */
export const authorizeExactRoles = (...allowedRoles) => (req, _res, next) => {
  if (!req.user) {
    return next(new ApiError(401, 'AUTH_REQUIRED', 'Authentication required.'));
  }

  if (!allowedRoles.includes(req.user.role)) {
    return next(
      new ApiError(
        403,
        'FORBIDDEN_ROLE',
        'You do not have permission to perform this action.'
      )
    );
  }

  return next();
};
