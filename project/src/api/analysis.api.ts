import { client, unwrapData, unwrap } from '@/api/client';
import { env } from '@/config/env';
import type { AnalysisStatus, ListQuery, Pagination } from '@/types/api';

export interface AnalysisSummary {
  id: string;
  filename: string;
  status: AnalysisStatus | string;
  fileType?: string;
  fileSizeBytes?: number;
  createdAt: string;
  completedAt?: string | null;
}

export interface AnalysisStage {
  name: string;
  status: 'pending' | 'running' | 'completed' | 'failed' | 'skipped' | string;
  startedAt?: string | null;
  finishedAt?: string | null;
  detail?: string | null;
}

export interface AnalysisDetail extends AnalysisSummary {
  stages?: AnalysisStage[];
  currentStage?: string | null;
  error?: string | null;
}

export interface AnalysisListResponse {
  items: AnalysisSummary[];
  pagination: Pagination | null;
}

export const analysisApi = {
  create: (fileId: string) => unwrapData<{ id: string }>(client.post('/analysis', { fileId })),

  get: (id: string, signal?: AbortSignal) => unwrapData<AnalysisDetail>(client.get(`/analysis/${encodeURIComponent(id)}`, { signal })),

  cancel: (id: string) => unwrapData<unknown>(client.post(`/analysis/${encodeURIComponent(id)}/cancel`)),

  list: (query: ListQuery, signal?: AbortSignal) =>
    unwrap<AnalysisListResponse>(client.get('/analysis', { params: toSearchParams(query), signal })),

  /** Path for the SSE stream consumed by useSSE. */
  eventsPath: (id: string) => `/analysis/${encodeURIComponent(id)}/events`,

  results: (id: string, signal?: AbortSignal) =>
    unwrapData<unknown>(client.get(`/analysis/${encodeURIComponent(id)}/results`, { signal })),

  history: (query: ListQuery, signal?: AbortSignal) =>
    unwrap<AnalysisListResponse>(client.get('/analysis/history', { params: toSearchParams(query), signal })),
};

export function toSearchParams(query: ListQuery): Record<string, string> {
  const params: Record<string, string> = {};
  if (query.page && query.page !== 1) params.page = String(query.page);
  if (query.pageSize && query.pageSize !== env.defaultPageSize) params.pageSize = String(query.pageSize);
  if (query.search) params.search = query.search;
  if (query.sortBy) params.sortBy = query.sortBy;
  if (query.sortDir) params.sortDir = query.sortDir;
  for (const key of ['status', 'fileType', 'role', 'level'] as const) {
    const value = query[key];
    if (value) params[key] = value;
  }
  return params;
}
