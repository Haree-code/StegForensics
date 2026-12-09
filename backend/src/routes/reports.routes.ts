import { Router, type RequestHandler } from 'express';
import { query } from 'express-validator';
import { reportController } from '../controllers/report.controller.js';
import { requireAuth } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { rejectUnknownQueryParams, uuidParamRule } from '../validators/analysis.validator.js';

const asyncHandler = (fn: (req: Parameters<RequestHandler>[0], res: Parameters<RequestHandler>[1]) => Promise<void> | void): RequestHandler =>
  (req, res, next) => {
    Promise.resolve(fn(req, res)).catch(next);
  };

export const reportsRouter = Router();

reportsRouter.use(requireAuth);

reportsRouter.get(
  '/analysis/:analysisId',
  rejectUnknownQueryParams(new Set(['format'])),
  validate([
    ...uuidParamRule('analysisId'),
    query('format').optional().isIn(['pdf', 'json']).withMessage('format must be pdf or json'),
  ]),
  asyncHandler(reportController.exportAnalysis),
);
