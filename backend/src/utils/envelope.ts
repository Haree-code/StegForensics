import type { Response } from 'express';

export interface PaginationMeta {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

export interface FieldErrorItem {
  field?: string;
  message: string;
  code?: string;
}

export interface SuccessEnvelope<T> {
  success: true;
  message: string;
  data: T;
  pagination?: PaginationMeta | null;
}

export interface ErrorEnvelope {
  success: false;
  message: string;
  code?: string;
  errors?: FieldErrorItem[];
}

export function sendSuccess<T>(
  res: Response,
  options: {
    status?: number;
    message?: string;
    data: T;
    pagination?: PaginationMeta | null;
  },
): Response {
  const payload: SuccessEnvelope<T> = {
    success: true,
    message: options.message ?? 'Operation completed',
    data: options.data,
  };
  if (options.pagination !== undefined) {
    payload.pagination = options.pagination;
  }
  return res.status(options.status ?? 200).json(payload);
}

export function sendError(
  res: Response,
  options: {
    status: number;
    message: string;
    code?: string;
    errors?: FieldErrorItem[];
  },
): Response {
  const payload: ErrorEnvelope = {
    success: false,
    message: options.message,
  };
  if (options.code) payload.code = options.code;
  if (options.errors && options.errors.length > 0) payload.errors = options.errors;
  return res.status(options.status).json(payload);
}
