import { query, withTransaction } from '../db/pool.js';

export interface RefreshTokenRecord {
  id: string;
  userId: string;
  familyId: string;
  tokenHash: string;
  expiresAt: string;
  revokedAt: string | null;
  replacedBy: string | null;
  createdAt: string;
}

interface SessionRow {
  id: string;
  user_id: string;
  family_id: string;
  refresh_token_hash: string;
  expires_at: Date | string;
  revoked_at: Date | string | null;
  replaced_by: string | null;
  created_at: Date | string;
}

function mapSession(row: SessionRow): RefreshTokenRecord {
  return {
    id: row.id,
    userId: row.user_id,
    familyId: row.family_id,
    tokenHash: row.refresh_token_hash,
    expiresAt: new Date(row.expires_at).toISOString(),
    revokedAt: row.revoked_at ? new Date(row.revoked_at).toISOString() : null,
    replacedBy: row.replaced_by,
    createdAt: new Date(row.created_at).toISOString(),
  };
}

export const sessionRepository = {
  async createRefreshToken(input: {
    userId: string;
    familyId: string;
    tokenHash: string;
    expiresAt: Date;
    userAgent?: string | null;
    ip?: string | null;
  }): Promise<RefreshTokenRecord> {
    const res = await query<SessionRow>(
      `INSERT INTO sessions (user_id, family_id, refresh_token_hash, user_agent, ip, expires_at)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING id, user_id, family_id, refresh_token_hash, expires_at, revoked_at, replaced_by, created_at`,
      [
        input.userId,
        input.familyId,
        input.tokenHash,
        input.userAgent ?? null,
        input.ip ?? null,
        input.expiresAt,
      ],
    );
    return mapSession(res.rows[0]);
  },

  async findByHash(tokenHash: string): Promise<RefreshTokenRecord | null> {
    const res = await query<SessionRow>(
      `SELECT id, user_id, family_id, refresh_token_hash, expires_at, revoked_at, replaced_by, created_at
       FROM sessions
       WHERE refresh_token_hash = $1`,
      [tokenHash],
    );
    return res.rows[0] ? mapSession(res.rows[0]) : null;
  },

  async rotateToken(input: {
    oldTokenId: string;
    userId: string;
    familyId: string;
    newTokenHash: string;
    newExpiresAt: Date;
  }): Promise<RefreshTokenRecord> {
    return withTransaction(async (client) => {
      const inserted = await client.query<SessionRow>(
        `INSERT INTO sessions (user_id, family_id, refresh_token_hash, expires_at)
         VALUES ($1, $2, $3, $4)
         RETURNING id, user_id, family_id, refresh_token_hash, expires_at, revoked_at, replaced_by, created_at`,
        [input.userId, input.familyId, input.newTokenHash, input.newExpiresAt],
      );
      const next = inserted.rows[0];
      await client.query(
        `UPDATE sessions
         SET revoked_at = now(), replaced_by = $2
         WHERE id = $1`,
        [input.oldTokenId, next.id],
      );
      return mapSession(next);
    });
  },

  async revokeFamily(familyId: string): Promise<void> {
    await query(
      `UPDATE sessions
       SET revoked_at = COALESCE(revoked_at, now())
       WHERE family_id = $1`,
      [familyId],
    );
  },

  async revokeAllForUser(userId: string): Promise<void> {
    await query(
      `UPDATE sessions
       SET revoked_at = COALESCE(revoked_at, now())
       WHERE user_id = $1`,
      [userId],
    );
  },
};
