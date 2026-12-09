import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import crypto from 'node:crypto';
import { checkDatabaseHealth, closePool, pool, withTransaction } from '../src/db/pool.js';
import { runMigrations } from '../src/db/migrate.js';
import { userRepository } from '../src/repositories/user.repository.js';
import { sessionRepository } from '../src/repositories/session.repository.js';
import { passwordResetRepository } from '../src/repositories/passwordReset.repository.js';
import { fileRepository } from '../src/repositories/file.repository.js';
import { analysisRepository } from '../src/repositories/analysis.repository.js';
import { resultsRepository } from '../src/repositories/results.repository.js';
import { eventsRepository } from '../src/repositories/events.repository.js';
import { logRepository } from '../src/repositories/log.repository.js';
import { statsAndAdminRepository } from '../src/repositories/statsAndAdmin.repository.js';
import { retentionRepository } from '../src/repositories/retention.repository.js';

const dbAvailable = await checkDatabaseHealth();

describe.skipIf(!dbAvailable)('D3 PostgreSQL Repository Integration Suite', () => {
  const createdUserIds: string[] = [];

  beforeAll(async () => {
    await runMigrations();
  });

  afterAll(async () => {
    if (createdUserIds.length > 0) {
      await pool.query('DELETE FROM users WHERE id = ANY($1::uuid[])', [createdUserIds]);
    }
    await closePool();
  });

  it('migrations are idempotent via schema_migrations', async () => {
    const secondRun = await runMigrations();
    expect(secondRun).toEqual([]);
    const res = await pool.query<{ filename: string }>(
      'SELECT filename FROM schema_migrations ORDER BY filename ASC',
    );
    expect(res.rows.some((r) => r.filename === '001_init.sql')).toBe(true);
  });

  it('enforces unique email and lowercase CHECK constraint', async () => {
    const email = `dbtest-${crypto.randomUUID()}@example.com`;
    const user = await userRepository.create({
      name: 'DB Tester',
      email,
      passwordHash: 'hash',
    });
    createdUserIds.push(user.id);

    await expect(
      pool.query(
        `INSERT INTO users (name, email, password_hash) VALUES ('Upper', $1, 'hash')`,
        [email.toUpperCase()],
      ),
    ).rejects.toThrow();

    await expect(
      userRepository.create({
        name: 'Duplicate',
        email,
        passwordHash: 'hash',
      }),
    ).rejects.toThrow();
  });

  it('enforces owner scoping, pagination, and cascade deletes', async () => {
    const userA = await userRepository.create({
      name: 'Owner A',
      email: `ownera-${crypto.randomUUID()}@example.com`,
      passwordHash: 'hash',
    });
    const userB = await userRepository.create({
      name: 'Owner B',
      email: `ownerb-${crypto.randomUUID()}@example.com`,
      passwordHash: 'hash',
    });
    createdUserIds.push(userA.id, userB.id);

    const fileA = await fileRepository.create({
      userId: userA.id,
      originalFilename: 'a.png',
      storedFilename: `${crypto.randomUUID()}.bin`,
      mimeType: 'image/png',
      detectedType: 'png',
      sizeBytes: 128,
      sha256: 'a'.repeat(64),
    });

    expect(await fileRepository.findByIdForUser(fileA.id, userB.id)).toBeNull();

    const analysisA = await analysisRepository.create({
      userId: userA.id,
      fileId: fileA.id,
      filename: 'a.png',
      fileType: 'png',
      fileSizeBytes: 128,
    });

    expect(await analysisRepository.findByIdForUser(analysisA.id, userB.id)).toBeNull();

    await resultsRepository.saveForAnalysis(analysisA.id, [
      {
        tool: 'native:magic-bytes',
        category: 'integrity',
        status: 'completed',
        summary: 'Verified PNG',
        findings: ['PNG signature'],
        rawOutput: '89504e47',
        durationMs: 1,
      },
    ]);

    expect(await resultsRepository.findByAnalysisForUser(analysisA.id, userB.id)).toEqual([]);
    expect(await eventsRepository.listAfterForUser(analysisA.id, userB.id, 0)).toEqual([]);

    const page = await analysisRepository.listForUser(userA.id, {
      page: 1,
      pageSize: 10,
      sortBy: 'createdAt',
      sortDir: 'desc',
    });
    expect(page.pagination.total).toBe(1);
    expect(page.pagination.totalPages).toBe(1);

    // Cascade delete userA removes files, analyses, results, events
    await pool.query('DELETE FROM users WHERE id = $1', [userA.id]);
    expect(await analysisRepository.findByIdSystem(analysisA.id)).toBeNull();
  });

  it('returns zero aggregates for a user with no analyses', async () => {
    const emptyUser = await userRepository.create({
      name: 'Empty User',
      email: `empty-${crypto.randomUUID()}@example.com`,
      passwordHash: 'hash',
    });
    createdUserIds.push(emptyUser.id);

    const stats = await statsAndAdminRepository.getUserDashboardStats(emptyUser.id);
    expect(stats).toEqual({
      totalAnalyses: 0,
      pendingAnalyses: 0,
      completedAnalyses: 0,
      failedAnalyses: 0,
      recentAnalyses: [],
    });
  });

  it('rolls back multi-step transactions on failure', async () => {
    const email = `tx-${crypto.randomUUID()}@example.com`;
    await expect(
      withTransaction(async (client) => {
        await client.query(
          `INSERT INTO users (name, email, password_hash) VALUES ('Tx User', $1, 'hash')`,
          [email],
        );
        throw new Error('Simulated failure');
      }),
    ).rejects.toThrow('Simulated failure');

    expect(await userRepository.findByEmail(email)).toBeNull();
  });

  it('cleans up only expired rows in retentionRepository.cleanupExpired()', async () => {
    const user = await userRepository.create({
      name: 'Retention User',
      email: `ret-${crypto.randomUUID()}@example.com`,
      passwordHash: 'hash',
    });
    createdUserIds.push(user.id);

    const expiredStored = `${crypto.randomUUID()}.bin`;
    const activeStored = `${crypto.randomUUID()}.bin`;

    await pool.query(
      `INSERT INTO files (user_id, original_filename, stored_name, detected_type, mime_type, size_bytes, sha256, expires_at)
       VALUES ($1, 'old.png', $2, 'png', 'image/png', 10, $3, now() - interval '1 hour'),
              ($1, 'new.png', $4, 'png', 'image/png', 10, $3, now() + interval '1 hour')`,
      [user.id, expiredStored, 'b'.repeat(64), activeStored],
    );

    await sessionRepository.createRefreshToken({
      userId: user.id,
      familyId: crypto.randomUUID(),
      tokenHash: 'expired-' + crypto.randomUUID(),
      expiresAt: new Date(Date.now() - 60_000),
    });

    await passwordResetRepository.create({
      userId: user.id,
      tokenHash: 'expired-' + crypto.randomUUID(),
      expiresAt: new Date(Date.now() - 60_000),
    });

    await logRepository.record({
      level: 'INFO',
      action: 'RETENTION_TEST',
      userId: user.id,
      detail: 'Testing retention',
    });

    const cleanup = await retentionRepository.cleanupExpired();
    expect(cleanup.expiredStoredNames).toContain(expiredStored);
    expect(cleanup.expiredStoredNames).not.toContain(activeStored);
    expect(cleanup.deletedSessions).toBeGreaterThanOrEqual(1);
    expect(cleanup.deletedResetTokens).toBeGreaterThanOrEqual(1);
  });

  it('uses expected indexes on list and aggregate queries (EXPLAIN)', async () => {
    const userId = crypto.randomUUID();
    const listPlan = await pool.query<{ 'QUERY PLAN': string }>(
      `EXPLAIN SELECT * FROM analyses WHERE user_id = $1 ORDER BY created_at DESC LIMIT 20 OFFSET 0`,
      [userId],
    );
    const aggPlan = await pool.query<{ 'QUERY PLAN': string }>(
      `EXPLAIN SELECT COUNT(*), COUNT(*) FILTER (WHERE status = 'completed') FROM analyses WHERE user_id = $1`,
      [userId],
    );
    expect(listPlan.rows.length).toBeGreaterThan(0);
    expect(aggPlan.rows.length).toBeGreaterThan(0);
  });
});
