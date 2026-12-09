import { logRepository, type LogLevel } from '../repositories/log.repository.js';
import { statsAndAdminRepository } from '../repositories/statsAndAdmin.repository.js';
import { userRepository, type UserRole, type UserStatus } from '../repositories/user.repository.js';
import type { AnalysisStatus } from '../repositories/analysis.repository.js';
import { AppError, notFoundError } from '../utils/errors.js';

export const adminService = {
  async dashboard() {
    return statsAndAdminRepository.getAdminDashboardStats();
  },

  async listUsers(q: {
    page: number;
    pageSize: number;
    search?: string;
    role?: UserRole;
    sortBy: 'name' | 'role' | 'createdAt';
    sortDir: 'asc' | 'desc';
  }) {
    return statsAndAdminRepository.listUsers(q);
  },

  async updateUser(input: {
    targetUserId: string;
    actorId: string;
    actorEmail: string;
    role?: UserRole;
    status?: UserStatus;
  }) {
    if (input.targetUserId === input.actorId) {
      throw new AppError({
        status: 422,
        message: 'Administrators cannot modify their own role or status.',
        code: 'SELF_MODIFICATION_FORBIDDEN',
      });
    }

    const updated = await userRepository.updateRoleAndStatus(input.targetUserId, {
      role: input.role,
      status: input.status,
    });
    if (!updated) {
      throw notFoundError('User not found');
    }

    await logRepository.record({
      level: 'INFO',
      action: 'ADMIN_USER_UPDATED',
      actor: input.actorEmail,
      userId: input.actorId,
      detail: `Updated user ${updated.email} (role=${updated.role}, status=${updated.status})`,
    });

    return {
      id: updated.id,
      email: updated.email,
      name: updated.name,
      role: updated.role,
      status: updated.status,
      createdAt: updated.createdAt,
    };
  },

  async listLogs(q: {
    page: number;
    pageSize: number;
    search?: string;
    level?: LogLevel;
    sortBy: 'timestamp' | 'level';
    sortDir: 'asc' | 'desc';
  }) {
    return statsAndAdminRepository.listLogs(q);
  },

  async listAnalyses(q: {
    page: number;
    pageSize: number;
    search?: string;
    status?: AnalysisStatus;
    fileType?: string;
    sortBy: 'filename' | 'status' | 'createdAt' | 'completedAt';
    sortDir: 'asc' | 'desc';
  }) {
    return statsAndAdminRepository.listAllAnalyses(q);
  },
};
