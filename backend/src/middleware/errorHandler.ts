import type { Request, Response, NextFunction } from 'express';
import multer from 'multer';
import { logger } from '../config/logger.js';
import { AppError } from '../utils/errors.js';
import { sendError } from '../utils/envelope.js';

export function notFoundHandler(_req: Request, res: Response): void {
  sendError(res, {
    status: 404,
    message: 'Endpoint not found',
    code: 'ROUTE_NOT_FOUND',
  });
}

export function errorHandler(err: unknown, req: Request, res: Response, _next: NextFunction): void {
  if (res.headersSent) return;

  if (err instanceof AppError) {
    sendError(res, {
      status: err.status,
      message: err.message,
      code: err.code,
      errors: err.errors,
    });
    return;
  }

  if (err instanceof multer.MulterError) {
    if (err.code === 'LIMIT_FILE_SIZE') {
      sendError(res, {
        status: 413,
        message: 'Uploaded file exceeds the maximum allowed size.',
        code: 'FILE_TOO_LARGE',
      });
      return;
    }
    sendError(res, {
      status: 422,
      message: 'Invalid file upload request.',
      code: 'UPLOAD_ERROR',
    });
    return;
  }

  if (err instanceof SyntaxError && 'status' in err && (err as { status?: number }).status === 400) {
    sendError(res, {
      status: 400,
      message: 'Malformed JSON request body.',
      code: 'INVALID_JSON',
    });
    return;
  }

  const pgCode =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: unknown }).code)
      : undefined;
  const isDbConnError =
    pgCode === 'ECONNREFUSED' ||
    pgCode === 'ENOTFOUND' ||
    pgCode === '3D000' ||
    (err instanceof AggregateError &&
      err.errors.some(
        (e) =>
          typeof e === 'object' &&
          e !== null &&
          'code' in e &&
          (e as { code?: unknown }).code === 'ECONNREFUSED',
      ));

  if (isDbConnError) {
    logger.error({ err, requestId: req.requestId, method: req.method, path: req.path }, 'Database connection error');
    sendError(res, {
      status: 503,
      message: 'Database is unavailable. Configure DATABASE_URL in backend/.env and run migrations.',
      code: 'DATABASE_UNAVAILABLE',
    });
    return;
  }

  logger.error({ err, requestId: req.requestId, method: req.method, path: req.path }, 'Unhandled server error');
  sendError(res, {
    status: 500,
    message: 'An unexpected internal error occurred.',
    code: 'INTERNAL_ERROR',
  });
}
