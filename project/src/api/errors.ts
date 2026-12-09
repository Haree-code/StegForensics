import { env } from '@/config/env';

/** Normalized error thrown by every service call. */
export class ApiError extends Error {
  readonly status: number;
  readonly code?: string;
  readonly fieldErrors?: Record<string, string>;
  readonly retryAfterSeconds?: number;

  constructor(params: {
    status: number;
    message: string;
    code?: string;
    fieldErrors?: Record<string, string>;
    retryAfterSeconds?: number;
  }) {
    super(params.message);
    this.name = 'ApiError';
    this.status = params.status;
    this.code = params.code;
    this.fieldErrors = params.fieldErrors;
    this.retryAfterSeconds = params.retryAfterSeconds;
  }

  get isAuthError(): boolean {
    return this.status === 401;
  }

  get isRateLimited(): boolean {
    return this.status === 429;
  }
}

interface RawFieldError {
  field?: string;
  path?: string;
  message: string;
}

function collectFieldErrors(payload: unknown): Record<string, string> | undefined {
  if (typeof payload !== 'object' || payload === null) return undefined;
  const record = payload as Record<string, unknown>;

  const details = record.details ?? record.errors ?? record.fieldErrors;
  if (!Array.isArray(details) || details.length === 0) return undefined;

  const out: Record<string, string> = {};
  for (const raw of details as RawFieldError[]) {
    const key = raw.field ?? raw.path;
    if (typeof key === 'string' && typeof raw.message === 'string') {
      out[key] = raw.message;
    }
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

export function normalizeAxiosError(err: unknown): ApiError {
  if (ApiError instanceof Object && err instanceof ApiError) return err;

  if (typeof err === 'object' && err !== null && 'response' in err) {
    const axiosErr = err as { response?: { status?: number; data?: unknown; headers?: Record<string, unknown> } };
    const status = axiosErr.response?.status ?? 0;
    const payload: unknown = axiosErr.response?.data;

    let message = 'Something went wrong. Please try again.';
    let code: string | undefined;
    if (typeof payload === 'object' && payload !== null) {
      const record = payload as Record<string, unknown>;
      if (typeof record.message === 'string' && record.message.length > 0) message = record.message;
      if (typeof record.code === 'string') code = record.code;
    } else if (typeof payload === 'string' && payload.length > 0 && payload.length < 300) {
      message = payload;
    }

    const retryHeader = axiosErr.response?.headers?.['retry-after'];
    const retryAfterSeconds =
      typeof retryHeader === 'string'
        ? Number.parseInt(retryHeader, 10) || undefined
        : typeof retryHeader === 'number'
          ? retryHeader
          : undefined;

    return new ApiError({
      status,
      message,
      code,
      fieldErrors: collectFieldErrors(payload),
      retryAfterSeconds,
    });
  }

  if (typeof err === 'object' && err !== null && 'request' in err) {
    return new ApiError({ status: 0, message: 'Cannot reach the server. Check your connection and try again.' });
  }

  return new ApiError({ status: 0, message: 'Unexpected error. Please try again.' });
}

/** Thrown by the SSE layer for stream-level problems (no HTTP status). */
export class SseError extends Error {
  constructor(message: string, readonly cause?: unknown) {
    super(message);
    this.name = 'SseError';
  }
}

export { env };
