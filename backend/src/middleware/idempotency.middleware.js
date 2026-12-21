import { ApiError } from '../utils/ApiError.js';

export const requireIdempotencyKey = (req, _res, next) => {
  const key = req.get('Idempotency-Key')?.trim();
  if (!key || key.length < 8 || key.length > 128) {
    return next(
      new ApiError(
        400,
        'IDEMPOTENCY_KEY_REQUIRED',
        'A valid Idempotency-Key header (8-128 characters) is required for financial operations.'
      )
    );
  }
  req.idempotencyKey = key;
  return next();
};
