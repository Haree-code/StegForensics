import { client, unwrap } from '@/api/client';
import type { ListQuery, Pagination } from '@/types/api';
import { toSearchParams, type AnalysisListResponse } from '@/api/analysis.api';

export interface AdminUser {
  id: string;
  email: string;
  name: string;
  role: string;
  status: string;
  createdAt: string;
  analysisCount?: number;
}

export interface AdminUserListResponse {
  items: AdminUser[];
  pagination: Pagination | null;
}

export interface AdminLogEntry {
  id: string;
  timestamp: string;
  level: string;
  actor?: string | null;
  action: string;
  detail?: string | null;
}

export interface AdminLogListResponse {
  items: AdminLogEntry[];
  pagination: Pagination | null;
}

export interface DashboardStats {
  [key: string]: unknown;
}

export const adminApi = {
  dashboard: (signal?: AbortSignal) => unwrap<DashboardStats>(client.get('/admin/dashboard', { signal })),

  users: (query: ListQuery, signal?: AbortSignal) =>
    unwrap<AdminUserListResponse>(client.get('/admin/users', { params: toSearchParams(query), signal })),

  setUserRole: (userId: string, role: string) =>
    unwrap<unknown>(client.patch(`/admin/users/${encodeURIComponent(userId)}`, { role })),

  setUserStatus: (userId: string, status: string) =>
    unwrap<unknown>(client.patch(`/admin/users/${encodeURIComponent(userId)}`, { status })),

  logs: (query: ListQuery, signal?: AbortSignal) =>
    unwrap<AdminLogListResponse>(client.get('/admin/logs', { params: toSearchParams(query), signal })),

  analyses: (query: ListQuery, signal?: AbortSignal) =>
    unwrap<AnalysisListResponse>(client.get('/admin/analyses', { params: toSearchParams(query), signal })),
};

export type { AnalysisListResponse };
