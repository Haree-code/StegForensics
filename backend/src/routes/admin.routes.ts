import { Router, type RequestHandler } from 'express';
import { adminController } from '../controllers/admin.controller.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { requireCsrf } from '../middleware/csrf.js';
import { validate } from '../middleware/validate.js';
import { rejectUnexpectedFields } from '../validators/auth.validator.js';
import {
  listAnalysisQueryRules,
  rejectUnknownAnalysisQuery,
  uuidParamRule,
} from '../validators/analysis.validator.js';
import {
  adminLogsQueryRules,
  adminUsersQueryRules,
  rejectUnknownAdminLogQuery,
  rejectUnknownAdminUserQuery,
  updateAdminUserRules,
} from '../validators/admin.validator.js';

const asyncHandler = (fn: (req: Parameters<RequestHandler>[0], res: Parameters<RequestHandler>[1]) => Promise<void> | void): RequestHandler =>
  (req, res, next) => {
    Promise.resolve(fn(req, res)).catch(next);
  };

export const adminRouter = Router();

adminRouter.use(requireAuth, requireRole('ADMIN'));

adminRouter.get('/dashboard', asyncHandler(adminController.dashboard));

adminRouter.get(
  '/users',
  rejectUnknownAdminUserQuery,
  validate(adminUsersQueryRules),
  asyncHandler(adminController.users),
);

adminRouter.patch(
  '/users/:id',
  requireCsrf,
  rejectUnexpectedFields(['role', 'status']),
  validate([...uuidParamRule('id'), ...updateAdminUserRules]),
  asyncHandler(adminController.updateUser),
);

adminRouter.get(
  '/logs',
  rejectUnknownAdminLogQuery,
  validate(adminLogsQueryRules),
  asyncHandler(adminController.logs),
);

adminRouter.get(
  '/analyses',
  rejectUnknownAnalysisQuery,
  validate(listAnalysisQueryRules),
  asyncHandler(adminController.analyses),
);
