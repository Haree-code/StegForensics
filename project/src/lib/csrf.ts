/** CSRF token is delivered by the backend as a non-HttpOnly cookie
 * (documented per deployment via VITE_CSRF_COOKIE_NAME). The Axios request
 * interceptor echoes it back in the configured header on mutating requests. */

const CSRF_COOKIE = import.meta.env.VITE_CSRF_COOKIE_NAME ?? 'csrf_token';

export function getCsrfToken(): string | null {
  const entry = document.cookie
    .split('; ')
    .find((row) => row.startsWith(`${CSRF_COOKIE}=`));
  return entry ? decodeURIComponent(entry.slice(CSRF_COOKIE.length + 1)) : null;
}
