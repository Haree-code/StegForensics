import type { Request, Response } from 'express';
import { config } from '../config/env.js';
import type { AnalysisStatus } from '../repositories/analysis.repository.js';
import type { LogLevel } from '../repositories/log.repository.js';
import type { UserRole, UserStatus } from '../repositories/user.repository.js';
import { adminService } from '../services/admin.service.js';
import { sendSuccess } from '../utils/envelope.js';
import { unauthorizedError } from '../utils/errors.js';

function paginationDefaults(req: Request) {
  const page = typeof req.query.page === 'number' ? req.query.page : 1;
  const pageSize =
    typeof req.query.pageSize === 'number'
      ? req.query.pageSize
      : config.PAGINATION_DEFAULT_PAGE_SIZE;
  const search = typeof req.query.search === 'string' && req.query.search.length > 0 ? req.query.search : undefined;
  const sortDir = (typeof req.query.sortDir === 'string' ? req.query.sortDir : 'desc') as 'asc' | 'desc';
  return { page, pageSize, search, sortDir };
}

export const adminController = {
  async dashboard(_req: Request, res: Response): Promise<void> {
    const data = await adminService.dashboard();
    sendSuccess(res, {
      message: 'Admin dashboard retrieved',
      data,
    });
  },

  async users(req: Request, res: Response): Promise<void> {
    const base = paginationDefaults(req);
    const role = typeof req.query.role === 'string' ? (req.query.role as UserRole) : undefined;
    const sortBy = (typeof req.query.sortBy === 'string' ? req.query.sortBy : 'createdAt') as
      | 'name'
      | 'role'
      | 'createdAt';

    const data = await adminService.listUsers({ ...base, role, sortBy });
    sendSuccess(res, {
      message: 'Users retrieved',
      data,
      pagination: data.pagination,
    });
  },

  async updateUser(req: Request, res: Response): Promise<void> {
    if (!req.user) throw unauthorizedError('Authentication required');
    const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
    const { role, status } = req.body as { role?: UserRole; status?: UserStatus };

    const updated = await adminService.updateUser({
      targetUserId: id,
      actorId: req.user.id,
      actorEmail: req.user.email,
      role,
      status,
    });

    sendSuccess(res, {
      message: 'User updated',
      data: updated,
    });
  },

  async logs(req: Request, res: Response): Promise<void> {
    const base = paginationDefaults(req);
    const level = typeof req.query.level === 'string' ? (req.query.level as LogLevel) : undefined;
    const sortBy = (typeof req.query.sortBy === 'string' ? req.query.sortBy : 'timestamp') as
      | 'timestamp'
      | 'level';

    const data = await adminService.listLogs({ ...base, level, sortBy });
    sendSuccess(res, {
      message: 'Audit logs retrieved',
      data,
      pagination: data.pagination,
    });
  },

  async analyses(req: Request, res: Response): Promise<void> {
    const base = paginationDefaults(req);
    const status = typeof req.query.status === 'string' ? (req.query.status as AnalysisStatus) : undefined;
    const fileType = typeof req.query.fileType === 'string' ? req.query.fileType : undefined;
    const sortBy = (typeof req.query.sortBy === 'string' ? req.query.sortBy : 'createdAt') as
      | 'filename'
      | 'status'
      | 'createdAt'
      | 'completedAt';

    const data = await adminService.listAnalyses({ ...base, status, fileType, sortBy });
    sendSuccess(res, {
      message: 'Analyses retrieved',
      data,
      pagination: data.pagination,
    });
  },
};
