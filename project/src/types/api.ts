/** Shared wire types. Response *shapes* are additionally validated at runtime
 * with Zod schemas in `src/schemas` where they feed forms or lists. */

export interface ApiEnvelope<T> {
  success: boolean;
  message?: string;
  data: T;
  pagination?: Pagination | null;
}

export interface Pagination {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

export type UserRole = 'USER' | 'ADMIN';

export type AnalysisStatus =
  | 'PENDING'
  | 'QUEUED'
  | 'PROCESSING'
  | 'COMPLETED'
  | 'FAILED'
  | 'CANCELED'
  | 'CANCELLED';

export type ToolRunStatus = 'completed' | 'failed' | 'skipped' | 'not_installed';

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  role: UserRole;
  createdAt?: string;
}

export interface ListQuery {
  page?: number;
  pageSize?: number;
  search?: string;
  sortBy?: string;
  sortDir?: 'asc' | 'desc';
  status?: string;
  fileType?: string;
  role?: string;
  level?: string;
}

export type SortDir = 'asc' | 'desc';
