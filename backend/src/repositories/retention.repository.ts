import { config } from '../config/env.js';
import { withTransaction } from '../db/pool.js';

export interface RetentionCleanupResult {
  expiredStoredNames: string[];
  deletedAnalyses: number;
  deletedSessions: number;
  deletedResetTokens: number;
}

export const retentionRepository = {
  async cleanupExpired(): Promise<RetentionCleanupResult> {
    return withTransaction(async (client) => {
      const filesRes = await client.query<{ stored_name: string }>(
        `DELETE FROM files
         WHERE expires_at < now() OR deleted_at IS NOT NULL
         RETURNING stored_name`,
      );

      const analysesRes = await client.query(
        `DELETE FROM analyses WHERE expires_at < now()`,
      );

      const sessionsRes = await client.query(
        `DELETE FROM sessions
         WHERE expires_at < now()
            OR (revoked_at IS NOT NULL AND revoked_at < now() - make_interval(days => $1))`,
        [config.SESSION_RETENTION_DAYS],
      );

      const resetsRes = await client.query(
        `DELETE FROM password_reset_tokens
         WHERE expires_at < now() OR used_at IS NOT NULL`,
      );

      return {
        expiredStoredNames: filesRes.rows.map((r) => r.stored_name),
        deletedAnalyses: analysesRes.rowCount ?? 0,
        deletedSessions: sessionsRes.rowCount ?? 0,
        deletedResetTokens: resetsRes.rowCount ?? 0,
      };
    });
  },
};
