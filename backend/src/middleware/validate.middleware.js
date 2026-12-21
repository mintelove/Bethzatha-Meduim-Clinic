import { ApiError } from '../utils/ApiError.js';

export const validate = (schema, source = 'body') => (req, _res, next) => {
  const result = schema.safeParse(req[source]);
  if (!result.success) {
    const details = result.error.issues.map((issue) => ({
      field: issue.path.join('.'),
      message: issue.message,
    }));
    return next(
      new ApiError(400, 'VALIDATION_ERROR', 'Validation failed.', details)
    );
  }
  req[source] = result.data;
  return next();
};
