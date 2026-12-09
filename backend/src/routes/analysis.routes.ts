import { Router, type RequestHandler } from 'express';
import { analysisController } from '../controllers/analysis.controller.js';
import { requireAuth } from '../middleware/auth.js';
import { requireCsrf } from '../middleware/csrf.js';
import { validate } from '../middleware/validate.js';
import { rejectUnexpectedFields } from '../validators/auth.validator.js';
import {
  createAnalysisRules,
  listAnalysisQueryRules,
  rejectUnknownAnalysisQuery,
  uuidParamRule,
} from '../validators/analysis.validator.js';

const asyncHandler = (fn: (req: Parameters<RequestHandler>[0], res: Parameters<RequestHandler>[1]) => Promise<void> | void): RequestHandler =>
  (req, res, next) => {
    Promise.resolve(fn(req, res)).catch(next);
  };

export const analysisRouter = Router();

analysisRouter.use(requireAuth);

analysisRouter.post(
  '/',
  requireCsrf,
  rejectUnexpectedFields(['fileId']),
  validate(createAnalysisRules),
  asyncHandler(analysisController.create),
);

analysisRouter.get(
  '/',
  rejectUnknownAnalysisQuery,
  validate(listAnalysisQueryRules),
  asyncHandler(analysisController.list),
);

analysisRouter.get(
  '/history',
  rejectUnknownAnalysisQuery,
  validate(listAnalysisQueryRules),
  asyncHandler(analysisController.list),
);

analysisRouter.get('/:id', validate(uuidParamRule('id')), asyncHandler(analysisController.get));

analysisRouter.get('/:id/events', validate(uuidParamRule('id')), asyncHandler(analysisController.events));

analysisRouter.get('/:id/results', validate(uuidParamRule('id')), asyncHandler(analysisController.results));

analysisRouter.post('/:id/cancel', requireCsrf, validate(uuidParamRule('id')), asyncHandler(analysisController.cancel));
