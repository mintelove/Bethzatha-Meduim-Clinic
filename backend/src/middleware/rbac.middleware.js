import { ApiError } from '../utils/ApiError.js';

export const authorizeRoles = (...allowedRoles) => (req, _res, next) => {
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
