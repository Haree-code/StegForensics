import type { FieldErrorItem } from './envelope.js';

export class AppError extends Error {
  readonly status: number;
  readonly code?: string;
  readonly errors?: FieldErrorItem[];

  constructor(params: {
    status: number;
    message: string;
    code?: string;
    errors?: FieldErrorItem[];
  }) {
    super(params.message);
    this.name = 'AppError';
    this.status = params.status;
    this.code = params.code;
    this.errors = params.errors;
  }
}

export function notFoundError(message = 'Resource not found'): AppError {
  return new AppError({ status: 404, message, code: 'NOT_FOUND' });
}

export function unauthorizedError(message = 'Authentication required'): AppError {
  return new AppError({ status: 401, message, code: 'UNAUTHORIZED' });
}

export function forbiddenError(message = 'Forbidden'): AppError {
  return new AppError({ status: 403, message, code: 'FORBIDDEN' });
}
