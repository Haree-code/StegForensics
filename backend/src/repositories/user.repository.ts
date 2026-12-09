import { config } from '../config/env.js';
import { query, withTransaction } from '../db/pool.js';

export type UserRole = 'USER' | 'ADMIN';
export type UserStatus = 'ACTIVE' | 'SUSPENDED';

export interface UserRecord {
  id: string;
  name: string;
  email: string;
  passwordHash: string;
  role: UserRole;
  status: UserStatus;
  createdAt: string;
  updatedAt: string;
}

export interface PublicUser {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  createdAt: string;
}

interface UserRow {
  id: string;
  name: string;
  email: string;
  password_hash: string;
  role: UserRole;
  is_active: boolean;
  created_at: Date | string;
  updated_at: Date | string;
}

function mapUser(row: UserRow): UserRecord {
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    passwordHash: row.password_hash,
    role: row.role,
    status: row.is_active ? 'ACTIVE' : 'SUSPENDED',
    createdAt: new Date(row.created_at).toISOString(),
    updatedAt: new Date(row.updated_at).toISOString(),
  };
}

export function toPublicUser(user: UserRecord): PublicUser {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    createdAt: user.createdAt,
  };
}

export const userRepository = {
  async findById(id: string): Promise<UserRecord | null> {
    const res = await query<UserRow>(
      `SELECT id, name, email, password_hash, role, is_active, created_at, updated_at
       FROM users
       WHERE id = $1`,
      [id],
    );
    return res.rows[0] ? mapUser(res.rows[0]) : null;
  },

  async findByEmail(email: string): Promise<UserRecord | null> {
    const res = await query<UserRow>(
      `SELECT id, name, email, password_hash, role, is_active, created_at, updated_at
       FROM users
       WHERE email = $1`,
      [email.toLowerCase()],
    );
    return res.rows[0] ? mapUser(res.rows[0]) : null;
  },

  async create(input: {
    name: string;
    email: string;
    passwordHash: string;
    role?: UserRole;
  }): Promise<UserRecord> {
    const normalizedEmail = input.email.toLowerCase();
    const effectiveRole: UserRole =
      input.role ??
      (config.ADMIN_BOOTSTRAP_EMAIL && normalizedEmail === config.ADMIN_BOOTSTRAP_EMAIL
        ? 'ADMIN'
        : 'USER');

    const res = await query<UserRow>(
      `INSERT INTO users (name, email, password_hash, role)
       VALUES ($1, $2, $3, $4)
       RETURNING id, name, email, password_hash, role, is_active, created_at, updated_at`,
      [input.name, normalizedEmail, input.passwordHash, effectiveRole],
    );
    return mapUser(res.rows[0]);
  },

  async registerWithSession(input: {
    name: string;
    email: string;
    passwordHash: string;
    familyId: string;
    refreshTokenHash: string;
    expiresAt: Date;
    userAgent?: string | null;
    ip?: string | null;
  }): Promise<UserRecord> {
    const normalizedEmail = input.email.toLowerCase();
    const role: UserRole =
      config.ADMIN_BOOTSTRAP_EMAIL && normalizedEmail === config.ADMIN_BOOTSTRAP_EMAIL
        ? 'ADMIN'
        : 'USER';

    return withTransaction(async (client) => {
      const userRes = await client.query<UserRow>(
        `INSERT INTO users (name, email, password_hash, role)
         VALUES ($1, $2, $3, $4)
         RETURNING id, name, email, password_hash, role, is_active, created_at, updated_at`,
        [input.name, normalizedEmail, input.passwordHash, role],
      );
      const user = mapUser(userRes.rows[0]);

      await client.query(
        `INSERT INTO sessions (user_id, family_id, refresh_token_hash, user_agent, ip, expires_at)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [
          user.id,
          input.familyId,
          input.refreshTokenHash,
          input.userAgent ?? null,
          input.ip ?? null,
          input.expiresAt,
        ],
      );

      return user;
    });
  },

  async updateProfile(id: string, input: { name: string; email: string }): Promise<UserRecord | null> {
    const res = await query<UserRow>(
      `UPDATE users
       SET name = $2, email = $3
       WHERE id = $1
       RETURNING id, name, email, password_hash, role, is_active, created_at, updated_at`,
      [id, input.name, input.email.toLowerCase()],
    );
    return res.rows[0] ? mapUser(res.rows[0]) : null;
  },

  async updatePassword(id: string, passwordHash: string): Promise<void> {
    await query(
      `UPDATE users
       SET password_hash = $2
       WHERE id = $1`,
      [id, passwordHash],
    );
  },

  async updateRoleAndStatus(
    id: string,
    updates: { role?: UserRole; status?: UserStatus },
  ): Promise<UserRecord | null> {
    const isActive =
      updates.status === undefined ? null : updates.status === 'ACTIVE';
    const res = await query<UserRow>(
      `UPDATE users
       SET role = COALESCE($2, role),
           is_active = COALESCE($3, is_active)
       WHERE id = $1
       RETURNING id, name, email, password_hash, role, is_active, created_at, updated_at`,
      [id, updates.role ?? null, isActive],
    );
    return res.rows[0] ? mapUser(res.rows[0]) : null;
  },
};
