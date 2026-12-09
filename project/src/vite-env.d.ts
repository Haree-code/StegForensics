/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_API_BASE_URL?: string;
  readonly VITE_API_PREFIX?: string;
  readonly VITE_CSRF_COOKIE_NAME?: string;
  readonly VITE_CSRF_HEADER_NAME?: string;
  readonly VITE_DEFAULT_PAGE_SIZE?: string;
  readonly VITE_MAX_PAGE_SIZE?: string;
  readonly VITE_SSE_EVENT_TIMEOUT_MS?: string;
  readonly VITE_SSE_RECONNECT_BASE_MS?: string;
  readonly VITE_SSE_RECONNECT_MAX_MS?: string;
  readonly VITE_SESSION_PROBE_DELAY_MS?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
