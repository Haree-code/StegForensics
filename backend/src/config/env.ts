import dotenv from 'dotenv';
import { z } from 'zod';

dotenv.config();

const csvList = (value: string): string[] =>
  value
    .split(',')
    .map((s) => s.trim())
    .filter((s) => s.length > 0);

const boolFromEnv = z.preprocess((val) => {
  if (typeof val === 'boolean') return val;
  if (typeof val === 'string') {
    const lower = val.trim().toLowerCase();
    if (lower === 'true' || lower === '1') return true;
    if (lower === 'false' || lower === '0' || lower === '') return false;
  }
  return val;
}, z.boolean());

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  API_PREFIX: z.string().trim().min(1).default('/api/v1'),
  CORS_ORIGINS: z.string().default('http://localhost:5173').transform(csvList),
  BODY_LIMIT: z.string().trim().min(1).default('100kb'),
  SERVE_FRONTEND: boolFromEnv.default(false),
  FRONTEND_DIST_DIR: z.string().trim().default('../project/dist'),

  DATABASE_URL: z.string().trim().min(1, 'DATABASE_URL is required'),
  TEST_DATABASE_URL: z.string().trim().optional(),
  DB_POOL_MAX: z.coerce.number().int().min(1).max(100).default(10),
  DB_POOL_IDLE_TIMEOUT_MS: z.coerce.number().int().min(1000).default(30_000),
  DB_POOL_CONN_TIMEOUT_MS: z.coerce.number().int().min(1000).default(5_000),
  DB_SSL: boolFromEnv.default(false),
  DB_SSL_REJECT_UNAUTHORIZED: boolFromEnv.default(true),
  ADMIN_BOOTSTRAP_EMAIL: z
    .string()
    .trim()
    .transform((v) => v.toLowerCase())
    .default(''),
  FILE_RETENTION_HOURS: z.coerce.number().int().min(1).default(24),
  ANALYSIS_RETENTION_DAYS: z.coerce.number().int().min(1).default(30),
  SESSION_RETENTION_DAYS: z.coerce.number().int().min(1).default(7),

  JWT_ACCESS_SECRET: z.string().min(32, 'JWT_ACCESS_SECRET must be at least 32 characters'),
  JWT_REFRESH_SECRET: z.string().min(32, 'JWT_REFRESH_SECRET must be at least 32 characters'),
  JWT_ACCESS_TTL: z.string().trim().min(1).default('15m'),
  JWT_REFRESH_TTL_DAYS: z.coerce.number().int().min(1).max(90).default(7),

  ACCESS_COOKIE_NAME: z.string().trim().min(1).default('access_token'),
  REFRESH_COOKIE_NAME: z.string().trim().min(1).default('refresh_token'),
  CSRF_COOKIE_NAME: z.string().trim().min(1).default('csrf_token'),
  CSRF_HEADER_NAME: z.string().trim().min(1).default('X-CSRF-Token'),
  COOKIE_SECURE: boolFromEnv.default(false),
  COOKIE_SAME_SITE: z.enum(['lax', 'strict', 'none']).default('lax'),

  BCRYPT_COST: z.coerce.number().int().min(10).max(15).default(12),
  PASSWORD_MIN_LENGTH: z.coerce.number().int().min(8).max(128).default(12),
  RESET_TOKEN_TTL_MINUTES: z.coerce.number().int().min(5).max(1440).default(30),

  RATE_LIMIT_WINDOW_MS: z.coerce.number().int().min(1000).default(900_000),
  RATE_LIMIT_MAX: z.coerce.number().int().min(1).default(200),
  AUTH_RATE_LIMIT_MAX: z.coerce.number().int().min(1).default(20),

  UPLOAD_DIR: z.string().trim().min(1).default('./uploads'),
  UPLOAD_MAX_BYTES: z.coerce.number().int().min(1024).default(26_214_400),
  UPLOAD_ALLOWED_EXTENSIONS: z
    .string()
    .default('.png,.jpg,.jpeg,.webp,.gif,.bmp,.tiff')
    .transform((v) => csvList(v).map((e) => (e.startsWith('.') ? e.toLowerCase() : `.${e.toLowerCase()}`))),
  UPLOAD_ALLOWED_MIME_TYPES: z
    .string()
    .default('image/png,image/jpeg,image/webp,image/gif,image/bmp,image/tiff')
    .transform((v) => csvList(v).map((m) => m.toLowerCase())),

  PAGINATION_DEFAULT_PAGE_SIZE: z.coerce.number().int().min(1).max(100).default(20),
  PAGINATION_MAX_PAGE_SIZE: z.coerce.number().int().min(1).max(500).default(100),

  JOB_CONCURRENCY: z.coerce.number().int().min(1).max(32).default(2),
  JOB_TIMEOUT_MS: z.coerce.number().int().min(5000).default(120_000),
  SSE_HEARTBEAT_MS: z.coerce.number().int().min(1000).max(85_000).default(25_000),
  TOOL_TIMEOUT_MS: z.coerce.number().int().min(1000).default(30_000),
  TOOL_MAX_OUTPUT_BYTES: z.coerce.number().int().min(1024).default(1_048_576),

  EXIFTOOL_PATH: z.string().trim().optional().default(''),
  FILE_BIN_PATH: z.string().trim().optional().default(''),
  BINWALK_PATH: z.string().trim().optional().default(''),
  STRINGS_PATH: z.string().trim().optional().default(''),
  PNGCHECK_PATH: z.string().trim().optional().default(''),
  ZSTEG_PATH: z.string().trim().optional().default(''),
  STEGHIDE_PATH: z.string().trim().optional().default(''),
  STEGOVERITAS_PATH: z.string().trim().optional().default(''),
  FOREMOST_PATH: z.string().trim().optional().default(''),
  WSL_DISTRO: z.string().trim().optional().default(''),
});

export type AppConfig = z.infer<typeof envSchema>;

function loadConfig(): AppConfig {
  const parsed = envSchema.safeParse(process.env);
  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((issue) => `${issue.path.join('.') || 'env'}: ${issue.message}`)
      .join('; ');
    throw new Error(`Invalid backend configuration: ${issues}`);
  }
  return parsed.data;
}

export const config: AppConfig = loadConfig();
