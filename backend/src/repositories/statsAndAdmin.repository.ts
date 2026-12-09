import { query } from '../db/pool.js';
import type { PaginationMeta } from '../utils/envelope.js';
import {
  fromDbAnalysisStatus,
  toDbAnalysisStatusFilter,
  type AnalysisStatus,
  type AnalysisSummary,
  type DbAnalysisStatus,
} from './analysis.repository.js';
import type { DbLogSeverity, LogLevel } from './log.repository.js';
import type { UserRole, UserStatus } from './user.repository.js';

export interface UserDashboardStats {
  totalAnalyses: number;
  pendingAnalyses: number;
  completedAnalyses: number;
  failedAnalyses: number;
  recentAnalyses: AnalysisSummary[];
}

export interface AdminDashboardStats {
  totalUsers: number;
  totalAnalyses: number;
  activeAnalyses: number;
  completedAnalyses: number;
  failedAnalyses: number;
}

export interface AdminUserItem {
  id: string;
  email: string;
  name: string;
  role: UserRole;
  status: UserStatus;
  createdAt: string;
  analysisCount: number;
}

export interface AdminLogItem {
  id: string;
  timestamp: string;
  level: LogLevel;
  actor: string | null;
  action: string;
  detail: string | null;
}

const USER_SORT_MAP: Record<'name' | 'role' | 'createdAt', string> = {
  name: 'u.name',
  role: 'u.role',
  createdAt: 'u.created_at',
};

const LOG_SORT_MAP: Record<'timestamp' | 'level', string> = {
  timestamp: 'l.created_at',
  level: 'l.severity',
};

const ANALYSIS_SORT_MAP: Record<'filename' | 'status' | 'createdAt' | 'completedAt', string> = {
  filename: 'original_filename',
  status: 'status',
  createdAt: 'created_at',
  completedAt: 'completed_at',
};

function toApiLogLevel(sev: DbLogSeverity): LogLevel {
  if (sev === 'error') return 'ERROR';
  if (sev === 'warn') return 'WARN';
  return 'INFO';
}

export const statsAndAdminRepository = {
  async getUserDashboardStats(userId: string): Promise<UserDashboardStats> {
    const agg = await query<{
      total: string;
      pending: string;
      completed: string;
      failed: string;
    }>(
      `SELECT
         COUNT(*)::text AS total,
         COUNT(*) FILTER (WHERE status IN ('queued', 'running'))::text AS pending,
         COUNT(*) FILTER (WHERE status = 'completed')::text AS completed,
         COUNT(*) FILTER (WHERE status IN ('failed', 'timed_out'))::text AS failed
       FROM analyses
       WHERE user_id = $1`,
      [userId],
    );

    const recent = await query<{
      id: string;
      original_filename: string;
      status: DbAnalysisStatus;
      detected_file_type: string;
      file_size: string | number;
      created_at: Date | string;
      completed_at: Date | string | null;
    }>(
      `SELECT id, original_filename, status, detected_file_type, file_size, created_at, completed_at
       FROM analyses
       WHERE user_id = $1
       ORDER BY created_at DESC
       LIMIT 5`,
      [userId],
    );

    const row = agg.rows[0];
    return {
      totalAnalyses: Number.parseInt(row?.total ?? '0', 10),
      pendingAnalyses: Number.parseInt(row?.pending ?? '0', 10),
      completedAnalyses: Number.parseInt(row?.completed ?? '0', 10),
      failedAnalyses: Number.parseInt(row?.failed ?? '0', 10),
      recentAnalyses: recent.rows.map((r) => ({
        id: r.id,
        filename: r.original_filename,
        status: fromDbAnalysisStatus(r.status),
        fileType: r.detected_file_type,
        fileSizeBytes: Number(r.file_size),
        createdAt: new Date(r.created_at).toISOString(),
        completedAt: r.completed_at ? new Date(r.completed_at).toISOString() : null,
      })),
    };
  },

  async getAdminDashboardStats(): Promise<AdminDashboardStats> {
    const [usersAgg, analysesAgg] = await Promise.all([
      query<{ total: string }>(`SELECT COUNT(*)::text AS total FROM users`),
      query<{ total: string; active: string; completed: string; failed: string }>(
        `SELECT
           COUNT(*)::text AS total,
           COUNT(*) FILTER (WHERE status IN ('queued', 'running'))::text AS active,
           COUNT(*) FILTER (WHERE status = 'completed')::text AS completed,
           COUNT(*) FILTER (WHERE status IN ('failed', 'timed_out'))::text AS failed
         FROM analyses`,
      ),
    ]);

    const a = analysesAgg.rows[0];
    return {
      totalUsers: Number.parseInt(usersAgg.rows[0]?.total ?? '0', 10),
      totalAnalyses: Number.parseInt(a?.total ?? '0', 10),
      activeAnalyses: Number.parseInt(a?.active ?? '0', 10),
      completedAnalyses: Number.parseInt(a?.completed ?? '0', 10),
      failedAnalyses: Number.parseInt(a?.failed ?? '0', 10),
    };
  },

  async listUsers(q: {
    page: number;
    pageSize: number;
    search?: string;
    role?: UserRole;
    sortBy: 'name' | 'role' | 'createdAt';
    sortDir: 'asc' | 'desc';
  }): Promise<{ items: AdminUserItem[]; pagination: PaginationMeta }> {
    const conditions: string[] = [];
    const params: unknown[] = [];

    if (q.role) {
      params.push(q.role);
      conditions.push(`u.role = $${params.length}`);
    }
    if (q.search) {
      params.push(`%${q.search}%`);
      conditions.push(`(u.name ILIKE $${params.length} OR u.email ILIKE $${params.length})`);
    }

    const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const countRes = await query<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM users u ${where}`,
      params,
    );
    const total = Number.parseInt(countRes.rows[0]?.count ?? '0', 10);
    const totalPages = total === 0 ? 0 : Math.ceil(total / q.pageSize);

    const sortCol = USER_SORT_MAP[q.sortBy];
    const sortDir = q.sortDir === 'asc' ? 'ASC' : 'DESC';
    const offset = (q.page - 1) * q.pageSize;

    const listParams = [...params, q.pageSize, offset];
    const res = await query<{
      id: string;
      email: string;
      name: string;
      role: UserRole;
      is_active: boolean;
      created_at: Date | string;
      analysis_count: string;
    }>(
      `SELECT u.id, u.email, u.name, u.role, u.is_active, u.created_at,
              COUNT(a.id)::text AS analysis_count
       FROM users u
       LEFT JOIN analyses a ON a.user_id = u.id
       ${where}
       GROUP BY u.id
       ORDER BY ${sortCol} ${sortDir}, u.id DESC
       LIMIT $${listParams.length - 1} OFFSET $${listParams.length}`,
      listParams,
    );

    return {
      items: res.rows.map((r) => ({
        id: r.id,
        email: r.email,
        name: r.name,
        role: r.role,
        status: r.is_active ? 'ACTIVE' : 'SUSPENDED',
        createdAt: new Date(r.created_at).toISOString(),
        analysisCount: Number.parseInt(r.analysis_count ?? '0', 10),
      })),
      pagination: { page: q.page, pageSize: q.pageSize, total, totalPages },
    };
  },

  async listLogs(q: {
    page: number;
    pageSize: number;
    search?: string;
    level?: LogLevel;
    sortBy: 'timestamp' | 'level';
    sortDir: 'asc' | 'desc';
  }): Promise<{ items: AdminLogItem[]; pagination: PaginationMeta }> {
    const conditions: string[] = [];
    const params: unknown[] = [];

    if (q.level) {
      if (q.level === 'DEBUG') {
        return {
          items: [],
          pagination: { page: q.page, pageSize: q.pageSize, total: 0, totalPages: 0 },
        };
      }
      params.push(q.level.toLowerCase());
      conditions.push(`l.severity = $${params.length}::log_severity`);
    }
    if (q.search) {
      params.push(`%${q.search}%`);
      conditions.push(
        `(l.action ILIKE $${params.length} OR l.message ILIKE $${params.length} OR COALESCE(u.email, '') ILIKE $${params.length})`,
      );
    }

    const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const countRes = await query<{ count: string }>(
      `SELECT COUNT(*)::text AS count
       FROM application_logs l
       LEFT JOIN users u ON u.id = l.user_id
       ${where}`,
      params,
    );
    const total = Number.parseInt(countRes.rows[0]?.count ?? '0', 10);
    const totalPages = total === 0 ? 0 : Math.ceil(total / q.pageSize);

    const sortCol = LOG_SORT_MAP[q.sortBy];
    const sortDir = q.sortDir === 'asc' ? 'ASC' : 'DESC';
    const offset = (q.page - 1) * q.pageSize;

    const listParams = [...params, q.pageSize, offset];
    const res = await query<{
      id: string | number;
      created_at: Date | string;
      severity: DbLogSeverity;
      actor_email: string | null;
      action: string;
      message: string;
    }>(
      `SELECT l.id, l.created_at, l.severity, u.email AS actor_email, l.action, l.message
       FROM application_logs l
       LEFT JOIN users u ON u.id = l.user_id
       ${where}
       ORDER BY ${sortCol} ${sortDir}, l.id DESC
       LIMIT $${listParams.length - 1} OFFSET $${listParams.length}`,
      listParams,
    );

    return {
      items: res.rows.map((r) => ({
        id: String(r.id),
        timestamp: new Date(r.created_at).toISOString(),
        level: toApiLogLevel(r.severity),
        actor: r.actor_email,
        action: r.action,
        detail: r.message,
      })),
      pagination: { page: q.page, pageSize: q.pageSize, total, totalPages },
    };
  },

  async listAllAnalyses(q: {
    page: number;
    pageSize: number;
    search?: string;
    status?: AnalysisStatus;
    fileType?: string;
    sortBy: 'filename' | 'status' | 'createdAt' | 'completedAt';
    sortDir: 'asc' | 'desc';
  }): Promise<{ items: AnalysisSummary[]; pagination: PaginationMeta }> {
    const conditions: string[] = [];
    const params: unknown[] = [];

    if (q.status) {
      params.push(toDbAnalysisStatusFilter(q.status));
      conditions.push(`status = ANY($${params.length}::analysis_status[])`);
    }
    if (q.fileType) {
      params.push(q.fileType.toLowerCase());
      conditions.push(`LOWER(detected_file_type) = $${params.length}`);
    }
    if (q.search) {
      params.push(`%${q.search}%`);
      conditions.push(`original_filename ILIKE $${params.length}`);
    }

    const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const countRes = await query<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM analyses ${where}`,
      params,
    );
    const total = Number.parseInt(countRes.rows[0]?.count ?? '0', 10);
    const totalPages = total === 0 ? 0 : Math.ceil(total / q.pageSize);

    const sortCol = ANALYSIS_SORT_MAP[q.sortBy];
    const sortDir = q.sortDir === 'asc' ? 'ASC' : 'DESC';
    const offset = (q.page - 1) * q.pageSize;

    const listParams = [...params, q.pageSize, offset];
    const res = await query<{
      id: string;
      original_filename: string;
      status: DbAnalysisStatus;
      detected_file_type: string;
      file_size: string | number;
      created_at: Date | string;
      completed_at: Date | string | null;
    }>(
      `SELECT id, original_filename, status, detected_file_type, file_size, created_at, completed_at
       FROM analyses
       ${where}
       ORDER BY ${sortCol} ${sortDir} NULLS LAST, id DESC
       LIMIT $${listParams.length - 1} OFFSET $${listParams.length}`,
      listParams,
    );

    return {
      items: res.rows.map((r) => ({
        id: r.id,
        filename: r.original_filename,
        status: fromDbAnalysisStatus(r.status),
        fileType: r.detected_file_type,
        fileSizeBytes: Number(r.file_size),
        createdAt: new Date(r.created_at).toISOString(),
        completedAt: r.completed_at ? new Date(r.completed_at).toISOString() : null,
      })),
      pagination: { page: q.page, pageSize: q.pageSize, total, totalPages },
    };
  },
};
