import { Router, type RequestHandler } from 'express';
import { requireAuth } from '../middleware/auth.js';
import { statsAndAdminRepository } from '../repositories/statsAndAdmin.repository.js';
import { sendSuccess } from '../utils/envelope.js';
import { unauthorizedError } from '../utils/errors.js';

const asyncHandler = (fn: (req: Parameters<RequestHandler>[0], res: Parameters<RequestHandler>[1]) => Promise<void> | void): RequestHandler =>
  (req, res, next) => {
    Promise.resolve(fn(req, res)).catch(next);
  };

export const dashboardRouter = Router();

dashboardRouter.use(requireAuth);

dashboardRouter.get(
  '/stats',
  asyncHandler(async (req, res) => {
    if (!req.user) throw unauthorizedError('Authentication required');
    const stats = await statsAndAdminRepository.getUserDashboardStats(req.user.id);
    sendSuccess(res, {
      message: 'Dashboard statistics retrieved',
      data: stats,
    });
  }),
);
