# StegoForensics

Frontend for a digital image forensics and steganography analysis platform. Users upload images, watch analyses stream live stage-by-stage, and inspect findings grouped by category. Administrators manage users, audit logs, and every analysis on the platform.

Built with React, TypeScript (strict), Vite, React Router, Axios, TanStack Query, Tailwind CSS, React Hook Form, and Zod.

## Getting started

```bash
npm install
cp .env.example .env   # fill in your backend URL
npm run dev
```

All configuration is environment-driven — nothing about the backend is hardcoded.

### Environment variables

| Variable | Purpose |
| --- | --- |
| `VITE_API_BASE_URL` | Backend origin (leave empty for same origin) |
| `VITE_API_PREFIX` | API path prefix (default `/api/v1`) |
| `VITE_CSRF_COOKIE_NAME` | Readable CSRF cookie the backend sets |
| `VITE_CSRF_HEADER_NAME` | Header the CSRF token is echoed back in |
| `VITE_DEFAULT_PAGE_SIZE` / `VITE_MAX_PAGE_SIZE` | Table pagination defaults |
| `VITE_SSE_EVENT_TIMEOUT_MS` | Stream watchdog before a reconnect |
| `VITE_SSE_RECONNECT_BASE_MS` / `VITE_SSE_RECONNECT_MAX_MS` | Reconnect backoff bounds |

## Scripts

| Script | What it does |
| --- | --- |
| `npm run dev` | Start the dev server |
| `npm run build` | Production build |
| `npm run test` | Vitest suite (schemas, guards, forms, URL sync, SSE) |
| `npm run lint` | ESLint |
| `npm run typecheck` | Strict TypeScript check |

## Architecture

- `src/api` — one Axios client with credentials + CSRF interceptors, standard `{success, message, data, pagination}` envelope unwrapping, and typed service modules (`auth`, `files`, `analysis`, `results`, `admin`, `reports`, `stats`). 401 triggers a single silent refresh; 429 surfaces retry-after.
- `src/schemas` — Zod schemas that both validate forms and document the backend contract.
- `src/context` — session (probe on load, refresh-on-401), toasts, error boundary.
- `src/routes` — `ProtectedRoute` and `RoleRoute`. Guards are UX only; the backend is authoritative.
- `src/hooks` — `useSSE` (EventSource with bounded backoff, watchdog, cleanup), `useUrlQueryState` (URL-synced table state), `usePageTitle`.
- `src/pages` + `src/components/{ui,layout,feature}` — pages built from the shared design system.

## Responsive behavior

The layout is mobile-first and reflows without losing function at any width:

- Under `1024px` the fixed sidebar becomes a slide-in drawer behind a menu button in a sticky top bar; everything above `1024px` uses the persistent sidebar.
- Stat cards, forms, filter bars, and result panels stack vertically on small screens and run multi-column at `sm`/`xl` breakpoints.
- Tables scroll horizontally rather than squashing; pagination, search, and status filters remain fully usable on phones.
- The upload dropzone, modals, and dialogs are touch-friendly and keyboard-operable at every size.

## Security posture

- Authentication uses HttpOnly cookies; no tokens in web storage.
- Every server string renders as text — no HTML injection sinks.
- Client-side file checks are convenience only; the server re-validates uploads.
- Route guards never authorize anything by themselves.

## Backend contract

The app expects the endpoints used in `src/api/*.api.ts` (auth, files, analysis with SSE events at `/analysis/:id/events`, results, admin, reports). Once the OpenAPI document is available, the Zod schemas in `src/schemas` are the place to tighten runtime validation to match it exactly.
