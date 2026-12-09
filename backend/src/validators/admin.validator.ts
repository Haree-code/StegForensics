import { body, query, type ValidationChain } from 'express-validator';
import { config } from '../config/env.js';
import { rejectUnknownQueryParams } from './analysis.validator.js';

export const rejectUnknownAdminUserQuery = rejectUnknownQueryParams(
  new Set(['page', 'pageSize', 'search', 'role', 'sortBy', 'sortDir']),
);

export const rejectUnknownAdminLogQuery = rejectUnknownQueryParams(
  new Set(['page', 'pageSize', 'search', 'level', 'sortBy', 'sortDir']),
);

function sharedPaginationRules(): ValidationChain[] {
  return [
    query('page').optional().isInt({ min: 1, max: 100_000 }).withMessage('page must be >= 1').toInt(),
    query('pageSize')
      .optional()
      .isInt({ min: 1, max: config.PAGINATION_MAX_PAGE_SIZE })
      .withMessage(`pageSize must be between 1 and ${config.PAGINATION_MAX_PAGE_SIZE}`)
      .toInt(),
    query('search')
      .optional()
      .isString()
      .custom((v: string) => !v.includes('\0'))
      .withMessage('Invalid search query')
      .trim()
      .isLength({ max: 100 })
      .withMessage('search must be at most 100 characters'),
    query('sortDir').optional().isIn(['asc', 'desc']).withMessage('sortDir must be asc or desc'),
  ];
}

export const adminUsersQueryRules: ValidationChain[] = [
  ...sharedPaginationRules(),
  query('role').optional().isIn(['USER', 'ADMIN']).withMessage('Invalid role filter'),
  query('sortBy').optional().isIn(['name', 'role', 'createdAt']).withMessage('Invalid sortBy column'),
];

export const adminLogsQueryRules: ValidationChain[] = [
  ...sharedPaginationRules(),
  query('level').optional().isIn(['DEBUG', 'INFO', 'WARN', 'ERROR']).withMessage('Invalid level filter'),
  query('sortBy').optional().isIn(['timestamp', 'level']).withMessage('Invalid sortBy column'),
];

export const updateAdminUserRules: ValidationChain[] = [
  body('role').optional().isIn(['USER', 'ADMIN']).withMessage('Invalid role'),
  body('status').optional().isIn(['ACTIVE', 'SUSPENDED']).withMessage('Invalid status'),
  body().custom((value) => {
    const obj = value as Record<string, unknown>;
    if (obj.role === undefined && obj.status === undefined) {
      throw new Error('At least one of role or status must be provided');
    }
    return true;
  }),
];
