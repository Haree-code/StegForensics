import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import crypto from 'node:crypto';
import express from 'express';
import cookieParser from 'cookie-parser';
import { createApp } from '../src/app.js';
import { userRepository, type UserRecord } from '../src/repositories/user.repository.js';
import { sessionRepository, type RefreshTokenRecord } from '../src/repositories/session.repository.js';
import { passwordResetRepository, type PasswordResetRecord } from '../src/repositories/passwordReset.repository.js';
import { logRepository } from '../src/repositories/log.repository.js';
import { requireAuth, requireRole } from '../src/middleware/auth.js';
import { errorHandler } from '../src/middleware/errorHandler.js';

function extractCookie(setCookies: string[] | string | undefined, name: string): string | undefined {
  const list = Array.isArray(setCookies) ? setCookies : setCookies ? [setCookies] : [];
  for (const raw of list) {
    const [pair] = raw.split(';');
    const idx = pair.indexOf('=');
    if (idx > 0 && pair.slice(0, idx) === name) {
      return decodeURIComponent(pair.slice(idx + 1));
    }
  }
  return undefined;
}

describe('B2 Authentication, Sessions, CSRF, and RBAC', () => {
  const users = new Map<string, UserRecord>();
  const tokens = new Map<string, RefreshTokenRecord>();
  const resets = new Map<string, PasswordResetRecord>();

  const app = createApp();
  const rbacApp = express();
  rbacApp.use(cookieParser());
  rbacApp.get('/api/v1/test-admin-only', requireAuth, requireRole('ADMIN'), (_req, res) => {
    res.json({ success: true, data: { ok: true } });
  });
  rbacApp.use(errorHandler);

  beforeEach(() => {
    users.clear();
    tokens.clear();
    resets.clear();
    vi.restoreAllMocks();

    vi.spyOn(logRepository, 'record').mockResolvedValue(undefined);

    vi.spyOn(userRepository, 'findByEmail').mockImplementation(async (email) => {
      for (const u of users.values()) {
        if (u.email === email) return u;
      }
      return null;
    });

    vi.spyOn(userRepository, 'findById').mockImplementation(async (id) => users.get(id) ?? null);

    vi.spyOn(userRepository, 'create').mockImplementation(async (input) => {
      const id = crypto.randomUUID();
      const now = new Date().toISOString();
      const record: UserRecord = {
        id,
        name: input.name,
        email: input.email,
        passwordHash: input.passwordHash,
        role: input.role ?? 'USER',
        status: 'ACTIVE',
        createdAt: now,
        updatedAt: now,
      };
      users.set(id, record);
      return record;
    });

    vi.spyOn(userRepository, 'updateProfile').mockImplementation(async (id, input) => {
      const existing = users.get(id);
      if (!existing) return null;
      const updated = { ...existing, name: input.name, email: input.email, updatedAt: new Date().toISOString() };
      users.set(id, updated);
      return updated;
    });

    vi.spyOn(userRepository, 'updatePassword').mockImplementation(async (id, passwordHash) => {
      const existing = users.get(id);
      if (existing) users.set(id, { ...existing, passwordHash, updatedAt: new Date().toISOString() });
    });

    vi.spyOn(sessionRepository, 'createRefreshToken').mockImplementation(async (input) => {
      const id = crypto.randomUUID();
      const rec: RefreshTokenRecord = {
        id,
        userId: input.userId,
        familyId: input.familyId,
        tokenHash: input.tokenHash,
        expiresAt: input.expiresAt.toISOString(),
        revokedAt: null,
        replacedBy: null,
        createdAt: new Date().toISOString(),
      };
      tokens.set(id, rec);
      return rec;
    });

    vi.spyOn(sessionRepository, 'findByHash').mockImplementation(async (hash) => {
      for (const t of tokens.values()) {
        if (t.tokenHash === hash) return t;
      }
      return null;
    });

    vi.spyOn(sessionRepository, 'rotateToken').mockImplementation(async (input) => {
      const nextId = crypto.randomUUID();
      const next: RefreshTokenRecord = {
        id: nextId,
        userId: input.userId,
        familyId: input.familyId,
        tokenHash: input.newTokenHash,
        expiresAt: input.newExpiresAt.toISOString(),
        revokedAt: null,
        replacedBy: null,
        createdAt: new Date().toISOString(),
      };
      tokens.set(nextId, next);
      const old = tokens.get(input.oldTokenId);
      if (old) tokens.set(old.id, { ...old, revokedAt: new Date().toISOString(), replacedBy: nextId });
      return next;
    });

    vi.spyOn(sessionRepository, 'revokeFamily').mockImplementation(async (familyId) => {
      for (const [id, t] of tokens.entries()) {
        if (t.familyId === familyId && !t.revokedAt) {
          tokens.set(id, { ...t, revokedAt: new Date().toISOString() });
        }
      }
    });

    vi.spyOn(sessionRepository, 'revokeAllForUser').mockImplementation(async (userId) => {
      for (const [id, t] of tokens.entries()) {
        if (t.userId === userId && !t.revokedAt) {
          tokens.set(id, { ...t, revokedAt: new Date().toISOString() });
        }
      }
    });

    vi.spyOn(passwordResetRepository, 'create').mockImplementation(async (input) => {
      const rec: PasswordResetRecord = {
        id: crypto.randomUUID(),
        userId: input.userId,
        tokenHash: input.tokenHash,
        expiresAt: input.expiresAt.toISOString(),
        usedAt: null,
      };
      resets.set(rec.id, rec);
      return rec;
    });

    vi.spyOn(passwordResetRepository, 'findValidByHash').mockImplementation(async (hash) => {
      for (const r of resets.values()) {
        if (r.tokenHash === hash && !r.usedAt && new Date(r.expiresAt).getTime() > Date.now()) {
          return r;
        }
      }
      return null;
    });

    vi.spyOn(passwordResetRepository, 'markUsed').mockImplementation(async (id) => {
      const r = resets.get(id);
      if (r) resets.set(id, { ...r, usedAt: new Date().toISOString() });
    });

    vi.spyOn(passwordResetRepository, 'invalidateForUser').mockImplementation(async (userId) => {
      for (const [id, r] of resets.entries()) {
        if (r.userId === userId && !r.usedAt) {
          resets.set(id, { ...r, usedAt: new Date().toISOString() });
        }
      }
    });
  });

  it('registers a user, sets HttpOnly auth cookies + readable CSRF cookie, and rejects duplicate email with 409', async () => {
    const res = await request(app).post('/api/v1/auth/register').send({
      name: 'Jane Doe',
      email: 'Jane@Example.com',
      password: 'Str0ng!Passw0rd',
    });

    expect(res.status).toBe(201);
    expect(res.body.success).toBe(true);
    expect(res.body.data.email).toBe('jane@example.com');
    expect(res.body.data.role).toBe('USER');
    expect(extractCookie(res.headers['set-cookie'], 'access_token')).toBeTruthy();
    expect(extractCookie(res.headers['set-cookie'], 'refresh_token')).toBeTruthy();
    expect(extractCookie(res.headers['set-cookie'], 'csrf_token')).toBeTruthy();

    const dup = await request(app).post('/api/v1/auth/register').send({
      name: 'Jane Two',
      email: 'jane@example.com',
      password: 'Str0ng!Passw0rd',
    });
    expect(dup.status).toBe(409);
    expect(dup.body.errors[0].field).toBe('email');
  });

  it('returns generic 401 for wrong password and nonexistent user', async () => {
    await request(app).post('/api/v1/auth/register').send({
      name: 'Jane Doe',
      email: 'jane@example.com',
      password: 'Str0ng!Passw0rd',
    });

    const badPass = await request(app).post('/api/v1/auth/login').send({
      email: 'jane@example.com',
      password: 'WrongPassword1!',
    });
    expect(badPass.status).toBe(401);
    expect(badPass.body.message).toBe('Invalid credentials');

    const noUser = await request(app).post('/api/v1/auth/login').send({
      email: 'nobody@example.com',
      password: 'WrongPassword1!',
    });
    expect(noUser.status).toBe(401);
    expect(noUser.body.message).toBe('Invalid credentials');
  });

  it('rotates refresh tokens and revokes entire family on reuse', async () => {
    const reg = await request(app).post('/api/v1/auth/register').send({
      name: 'Alice',
      email: 'alice@example.com',
      password: 'Str0ng!Passw0rd',
    });
    const refresh1 = extractCookie(reg.headers['set-cookie'], 'refresh_token')!;

    const rot1 = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', [`refresh_token=${refresh1}`]);
    expect(rot1.status).toBe(200);
    const refresh2 = extractCookie(rot1.headers['set-cookie'], 'refresh_token')!;
    expect(refresh2).toBeTruthy();
    expect(refresh2).not.toBe(refresh1);

    // Reuse old token refresh1 -> triggers family revocation
    const reuse = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', [`refresh_token=${refresh1}`]);
    expect(reuse.status).toBe(401);

    // Subsequent attempt with refresh2 must also fail because family was revoked
    const afterRevoke = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', [`refresh_token=${refresh2}`]);
    expect(afterRevoke.status).toBe(401);
  });

  it('enforces CSRF on state-changing authenticated endpoints and allows valid double-submit', async () => {
    const reg = await request(app).post('/api/v1/auth/register').send({
      name: 'Bob',
      email: 'bob@example.com',
      password: 'Str0ng!Passw0rd',
    });
    const access = extractCookie(reg.headers['set-cookie'], 'access_token')!;
    const csrf = extractCookie(reg.headers['set-cookie'], 'csrf_token')!;

    const noCsrf = await request(app)
      .patch('/api/v1/auth/me')
      .set('Cookie', [`access_token=${access}`])
      .send({ name: 'Bobby', email: 'bob@example.com' });
    expect(noCsrf.status).toBe(403);

    const withCsrf = await request(app)
      .patch('/api/v1/auth/me')
      .set('Cookie', [`access_token=${access}`, `csrf_token=${csrf}`])
      .set('X-CSRF-Token', csrf)
      .send({ name: 'Bobby', email: 'bob@example.com' });
    expect(withCsrf.status).toBe(200);
    expect(withCsrf.body.data.name).toBe('Bobby');
  });

  it('enforces RBAC (403 for USER, 200 for ADMIN)', async () => {
    const reg = await request(app).post('/api/v1/auth/register').send({
      name: 'Regular User',
      email: 'user@example.com',
      password: 'Str0ng!Passw0rd',
    });
    const userAccess = extractCookie(reg.headers['set-cookie'], 'access_token')!;

    const forbidden = await request(rbacApp)
      .get('/api/v1/test-admin-only')
      .set('Cookie', [`access_token=${userAccess}`]);
    expect(forbidden.status).toBe(403);

    // Promote user to ADMIN in store
    const stored = [...users.values()][0];
    users.set(stored.id, { ...stored, role: 'ADMIN' });

    const allowed = await request(rbacApp)
      .get('/api/v1/test-admin-only')
      .set('Cookie', [`access_token=${userAccess}`]);
    expect(allowed.status).toBe(200);
  });

  it('enforces password change rules and invalidates sessions on logout', async () => {
    const reg = await request(app).post('/api/v1/auth/register').send({
      name: 'Carol',
      email: 'carol@example.com',
      password: 'Str0ng!Passw0rd',
    });
    const access = extractCookie(reg.headers['set-cookie'], 'access_token')!;
    const refresh = extractCookie(reg.headers['set-cookie'], 'refresh_token')!;
    const csrf = extractCookie(reg.headers['set-cookie'], 'csrf_token')!;

    // Wrong currentPassword -> 403
    const wrongCurrent = await request(app)
      .patch('/api/v1/auth/password')
      .set('Cookie', [`access_token=${access}`, `csrf_token=${csrf}`])
      .set('X-CSRF-Token', csrf)
      .send({ currentPassword: 'Wrong!Password1', newPassword: 'An0ther!Passw0rd' });
    expect(wrongCurrent.status).toBe(403);

    // Same password -> 422
    const samePw = await request(app)
      .patch('/api/v1/auth/password')
      .set('Cookie', [`access_token=${access}`, `csrf_token=${csrf}`])
      .set('X-CSRF-Token', csrf)
      .send({ currentPassword: 'Str0ng!Passw0rd', newPassword: 'Str0ng!Passw0rd' });
    expect(samePw.status).toBe(422);

    // Logout revokes refresh token
    const out = await request(app)
      .post('/api/v1/auth/logout')
      .set('Cookie', [`access_token=${access}`, `csrf_token=${csrf}`])
      .set('X-CSRF-Token', csrf);
    expect(out.status).toBe(200);

    const refreshAfterLogout = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', [`refresh_token=${refresh}`]);
    expect(refreshAfterLogout.status).toBe(401);
  });
});
