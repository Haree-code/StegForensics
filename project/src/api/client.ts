import axios, { type AxiosError, type AxiosInstance, type InternalAxiosRequestConfig } from 'axios';
import { env } from '@/config/env';
import { ApiError, normalizeAxiosError } from '@/api/errors';
import type { ApiEnvelope } from '@/types/api';
import { getCsrfToken } from '@/lib/csrf';

let refreshing: Promise<boolean> | null = null;
let onAuthFailure: (() => void) | null = null;

/** Registered by AuthProvider so the interceptor can trigger a redirect. */
export function setAuthFailureHandler(handler: (() => void) | null): void {
  onAuthFailure = handler;
}

export const client: AxiosInstance = axios.create({
  baseURL: `${env.apiBaseUrl}${env.apiPrefix}`,
  withCredentials: true,
  timeout: 30_000,
});

client.interceptors.request.use((config: InternalAxiosRequestConfig) => {
  const csrf = getCsrfToken();
  if (csrf) config.headers.set(env.csrfHeaderName, csrf);
  return config;
});

client.interceptors.response.use(
  (response) => response,
  async (error: AxiosError) => {
    const apiError = normalizeAxiosError(error);
    const config = error.config as (InternalAxiosRequestConfig & { _retry?: boolean }) | undefined;

    // 401: try one silent refresh, then give up.
    if (apiError.isAuthError && config && !config._retry && !config.url?.includes('/auth/')) {
      config._retry = true;
      refreshing ??= refreshSession().finally(() => {
        refreshing = null;
      });
      const ok = await refreshing;
      if (ok) return client.request(config);
      onAuthFailure?.();
    }

    // 429: attach a user-facing hint about when to retry.
    if (apiError.isRateLimited && !apiError.retryAfterSeconds) {
      throw new ApiError({ ...apiError, retryAfterSeconds: 30 });
    }

    throw apiError;
  },
);

async function refreshSession(): Promise<boolean> {
  try {
    await client.post('/auth/refresh');
    return true;
  } catch {
    return false;
  }
}

/** Unwraps the standard `{success, message, data, pagination}` envelope. */
export async function unwrap<T>(promise: Promise<{ data: ApiEnvelope<T> }>): Promise<ApiEnvelope<T>> {
  try {
    const response = await promise;
    const body = response.data;
    if (typeof body !== 'object' || body === null || !('data' in body)) {
      throw new ApiError({ status: 0, message: 'Malformed server response.' });
    }
    return body;
  } catch (err) {
    if (err instanceof ApiError) throw err;
    throw normalizeAxiosError(err);
  }
}

export async function unwrapData<T>(promise: Promise<{ data: ApiEnvelope<T> }>): Promise<T> {
  return (await unwrap(promise)).data;
}

/** Downloads a blob and triggers a file save in the browser. */
export async function downloadBlob(promise: Promise<{ data: Blob; headers: Record<string, string> }>, fallbackName: string): Promise<void> {
  const response = await promise;
  const disposition = response.headers?.['content-disposition'] ?? '';
  const match = /filename\*?=(?:UTF-8''|")?([^";]+)/i.exec(disposition);
  const filename = match ? decodeURIComponent(match[1].replace(/"/g, '')) : fallbackName;
  const url = URL.createObjectURL(response.data);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}
