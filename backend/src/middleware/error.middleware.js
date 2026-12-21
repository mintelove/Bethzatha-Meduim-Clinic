import { ApiError } from '../utils/ApiError.js';
import { env } from '../config/env.js';

export const notFoundHandler = (req, _res, next) => {
  next(
    new ApiError(
      404,
      'ROUTE_NOT_FOUND',
      `Endpoint ${req.method} ${req.originalUrl} was not found.`
    )
  );
};

export const errorHandler = (err, _req, res, _next) => {
  let statusCode = err.statusCode || 500;
  let errorCode = err.errorCode || 'INTERNAL_SERVER_ERROR';
  let message = err.message || 'An unexpected error occurred.';
  let details = err.details || [];

  if (err.name === 'ValidationError') {
    statusCode = 400;
    errorCode = 'VALIDATION_ERROR';
    message = 'Request validation failed.';
    details = Object.values(err.errors || {}).map((e) => ({
      field: e.path,
      message: e.message,
    }));
  } else if (err.code === 11000) {
    statusCode = 409;
    errorCode = 'DUPLICATE_RECORD';
    const fields = Object.keys(err.keyPattern || {});
    message = `Duplicate value for ${fields.join(', ') || 'unique field'}.`;
  } else if (err.name === 'CastError') {
    statusCode = 400;
    errorCode = 'INVALID_IDENTIFIER';
    message = `Invalid ${err.path || 'identifier'} provided.`;
  } else if (err.message === 'Origin not allowed by CORS policy') {
    statusCode = 403;
    errorCode = 'CORS_FORBIDDEN';
  }

  if (statusCode >= 500 && env.nodeEnv === 'production') {
    message = 'Internal server error.';
    details = [];
  }

  const payload = {
    success: false,
    errorCode,
    message,
  };

  if (
    Array.isArray(details)
      ? details.length > 0
      : Boolean(details && typeof details === 'object' && Object.keys(details).length > 0)
  ) {
    payload.details = details;
  }

  if (env.nodeEnv === 'development' && statusCode >= 500) {
    payload.stack = err.stack;
  }

  res.status(statusCode).json(payload);
};
