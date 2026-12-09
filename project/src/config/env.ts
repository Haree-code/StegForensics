const num = (value: string | undefined, fallback: number): number => {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
};

export const env = {
  apiBaseUrl: import.meta.env.VITE_API_BASE_URL ?? '',
  apiPrefix: import.meta.env.VITE_API_PREFIX ?? '/api/v1',
  csrfHeaderName: import.meta.env.VITE_CSRF_HEADER_NAME ?? 'X-CSRF-Token',
  defaultPageSize: num(import.meta.env.VITE_DEFAULT_PAGE_SIZE, 20),
  maxPageSize: num(import.meta.env.VITE_MAX_PAGE_SIZE, 100),
  sseEventTimeoutMs: num(import.meta.env.VITE_SSE_EVENT_TIMEOUT_MS, 90_000),
  sseReconnectBaseMs: num(import.meta.env.VITE_SSE_RECONNECT_BASE_MS, 2_000),
  sseReconnectMaxMs: num(import.meta.env.VITE_SSE_RECONNECT_MAX_MS, 30_000),
  sessionProbeDelayMs: num(import.meta.env.VITE_SESSION_PROBE_DELAY_MS, 250),
} as const;

export type Env = typeof env;
