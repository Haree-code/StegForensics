# StegoForensics Backend

Production Express + TypeScript + PostgreSQL REST API for the **StegoForensics** digital image forensics and steganography analysis platform.

## Architecture

- `src/config/` — Zod-validated environment configuration (`env.ts`) and Pino logger with secret redaction (`logger.ts`).
- `src/db/` — PostgreSQL `pg` pool (`pool.ts`) and transactional migration runner (`migrate.ts`).
- `src/repositories/` — Parameterized SQL data access (`user`, `session`, `passwordReset`, `log`, `file`, `analysis`, `statsAndAdmin`).
- `src/middleware/` — Auth (`requireAuth`), RBAC (`requireRole`), double-submit CSRF (`requireCsrf`), validation (`validate`), rate limiting, request IDs, and centralized error handling.
- `src/validators/` — `express-validator` rules + unexpected-field and unknown-query-param rejection.
- `src/forensic/` — `FileIdentifier`, 10 native TypeScript analyzers, safe `execFile` external tool wrappers (`shell: false`), `ToolSelector`, `Aggregator`, and `Orchestrator`.
- `src/jobs/` — PostgreSQL-backed persistent `JobQueue` with `AbortController` cancellation, timeouts, temp-file cleanup, and `AnalysisEventBus` for SSE streaming.
- `src/routes/` & `src/controllers/` & `src/services/` — Versioned `/api/v1` REST API and PDFKit/JSON report generation.
- `openapi.yaml` — OpenAPI 3.1 contract matching the React frontend in `../project`.

## Quick Start

1. Configure environment:
   ```powershell
   cd backend
   Copy-Item .env.example .env
   ```
   Set `DATABASE_URL`, `JWT_ACCESS_SECRET` (32+ chars), and `JWT_REFRESH_SECRET` (32+ chars) in `backend/.env`.

2. Apply PostgreSQL migrations:
   ```powershell
   npm run migrate
   ```

3. Run both backend and frontend in development (from repository root):
   ```powershell
   npm run dev
   ```
   Or run the backend standalone:
   ```powershell
   cd backend
   npm run dev
   ```

## Production Build & Static Frontend Serving

1. Build the frontend (`../project/dist`) and backend (`./dist`):
   ```powershell
   npm --prefix project run build
   npm --prefix backend run build
   ```
2. Set `NODE_ENV=production` (or `SERVE_FRONTEND=true`) and `FRONTEND_DIST_DIR=../project/dist`, then run:
   ```powershell
   cd backend
   npm start
   ```
   Express serves static assets from `FRONTEND_DIST_DIR` and falls back to `index.html` for non-`/api/v1` routes.

## Docker

```powershell
cd backend
docker build -t stegoforensics-backend .
docker run --rm -p 4000:4000 --env-file .env stegoforensics-backend
```
The container runs as the unprivileged `stego` user (`uid 1001`).

## Testing & Quality Checks

```powershell
cd backend
npm run typecheck
npm run lint
npm test
```
