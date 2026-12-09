import type { Request, Response, NextFunction } from 'express';
import { body, param, query, type ValidationChain } from 'express-validator';
import { config } from '../config/env.js';
import { sendError } from '../utils/envelope.js';

const ALLOWED_LIST_QUERY_KEYS = new Set([
  'page',
  'pageSize',
  'search',
  'status',
  'fileType',
  'sortBy',
  'sortDir',
]);

export function rejectUnknownQueryParams(allowedKeys: ReadonlySet<string>) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const unknown = Object.keys(req.query).filter((k) => !allowedKeys.has(k));
    if (unknown.length > 0) {
      sendError(res, {
        status: 422,
        message: 'Validation failed',
        code: 'UNKNOWN_QUERY_PARAM',
        errors: unknown.map((field) => ({
          field,
          message: `Unknown query parameter: ${field}`,
          code: 'UNKNOWN_QUERY_PARAM',
        })),
      });
      return;
    }
    next();
  };
}

export const uuidParamRule = (name = 'id'): ValidationChain[] => [
  param(name).isUUID(4).withMessage(`Invalid ${name} format`),
];

export const createAnalysisRules: ValidationChain[] = [
  body('fileId').isUUID(4).withMessage('Valid fileId is required'),
];

export const rejectUnknownAnalysisQuery = rejectUnknownQueryParams(ALLOWED_LIST_QUERY_KEYS);

export const listAnalysisQueryRules: ValidationChain[] = [
  query('page')
    .optional()
    .isInt({ min: 1, max: 100_000 })
    .withMessage('page must be an integer >= 1')
    .toInt(),
  query('pageSize')
    .optional()
    .isInt({ min: 1, max: config.PAGINATION_MAX_PAGE_SIZE })
    .withMessage(`pageSize must be between 1 and ${config.PAGINATION_MAX_PAGE_SIZE}`)
    .toInt(),
  query('search')
    .optional()
    .isString()
    .custom((val: string) => !val.includes('\0'))
    .withMessage('Invalid search query')
    .trim()
    .isLength({ max: 100 })
    .withMessage('search must be at most 100 characters'),
  query('status')
    .optional()
    .isIn(['PENDING', 'QUEUED', 'PROCESSING', 'COMPLETED', 'FAILED', 'CANCELED'])
    .withMessage('Invalid status filter'),
  query('fileType')
    .optional()
    .isIn(['png', 'jpeg', 'jpg', 'webp', 'gif', 'bmp', 'tiff'])
    .withMessage('Invalid fileType filter'),
  query('sortBy')
    .optional()
    .isIn(['filename', 'status', 'createdAt', 'completedAt'])
    .withMessage('Invalid sortBy column'),
  query('sortDir')
    .optional()
    .isIn(['asc', 'desc'])
    .withMessage('sortDir must be asc or desc'),
];
