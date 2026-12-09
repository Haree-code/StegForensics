import { query } from '../db/pool.js';

export type LogLevel = 'DEBUG' | 'INFO' | 'WARN' | 'ERROR';
export type DbLogSeverity = 'info' | 'warn' | 'error';

function toDbSeverity(level: LogLevel): DbLogSeverity {
  if (level === 'ERROR') return 'error';
  if (level === 'WARN') return 'warn';
  return 'info';
}

export const logRepository = {
  async record(input: {
    level: LogLevel;
    action: string;
    actor?: string | null;
    detail?: string | null;
    userId?: string | null;
    ip?: string | null;
    requestId?: string | null;
  }): Promise<void> {
    await query(
      `INSERT INTO application_logs (user_id, action, severity, message, ip, request_id, metadata)
       VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb)`,
      [
        input.userId ?? null,
        input.action,
        toDbSeverity(input.level),
        input.detail ?? input.action,
        input.ip ?? null,
        input.requestId ?? null,
        JSON.stringify(input.actor ? { actor: input.actor } : {}),
      ],
    );
  },
};
