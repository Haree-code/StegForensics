import { query } from '../db/pool.js';

export interface PasswordResetRecord {
  id: string;
  userId: string;
  tokenHash: string;
  expiresAt: string;
  usedAt: string | null;
}

interface PasswordResetRow {
  id: string;
  user_id: string;
  token_hash: string;
  expires_at: Date | string;
  used_at: Date | string | null;
}

export const passwordResetRepository = {
  async create(input: {
    userId: string;
    tokenHash: string;
    expiresAt: Date;
  }): Promise<PasswordResetRecord> {
    const res = await query<PasswordResetRow>(
      `INSERT INTO password_reset_tokens (user_id, token_hash, expires_at)
       VALUES ($1, $2, $3)
       RETURNING id, user_id, token_hash, expires_at, used_at`,
      [input.userId, input.tokenHash, input.expiresAt],
    );
    const row = res.rows[0];
    return {
      id: row.id,
      userId: row.user_id,
      tokenHash: row.token_hash,
      expiresAt: new Date(row.expires_at).toISOString(),
      usedAt: row.used_at ? new Date(row.used_at).toISOString() : null,
    };
  },

  async findValidByHash(tokenHash: string): Promise<PasswordResetRecord | null> {
    const res = await query<PasswordResetRow>(
      `SELECT id, user_id, token_hash, expires_at, used_at
       FROM password_reset_tokens
       WHERE token_hash = $1 AND used_at IS NULL AND expires_at > NOW()`,
      [tokenHash],
    );
    const row = res.rows[0];
    if (!row) return null;
    return {
      id: row.id,
      userId: row.user_id,
      tokenHash: row.token_hash,
      expiresAt: new Date(row.expires_at).toISOString(),
      usedAt: null,
    };
  },

  async markUsed(id: string): Promise<void> {
    await query('UPDATE password_reset_tokens SET used_at = NOW() WHERE id = $1', [id]);
  },

  async invalidateForUser(userId: string): Promise<void> {
    await query(
      'UPDATE password_reset_tokens SET used_at = COALESCE(used_at, NOW()) WHERE user_id = $1',
      [userId],
    );
  },
};
