import { describe, it, expect, vi, beforeEach, afterAll } from 'vitest';
import request from 'supertest';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createApp } from '../src/app.js';
import { config } from '../src/config/env.js';
import { userRepository, type UserRecord } from '../src/repositories/user.repository.js';
import { fileRepository, type FileRecord } from '../src/repositories/file.repository.js';
import {
  analysisRepository,
  type AnalysisDetail,
  type AnalysisSummary,
} from '../src/repositories/analysis.repository.js';
import { logRepository } from '../src/repositories/log.repository.js';
import { signAccessToken } from '../src/utils/tokens.js';
import { validateOriginalFilename } from '../src/utils/fileSecurity.js';

const VALID_PNG = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
  0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
]);

const VALID_JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46]);

describe('B3 Files Upload Security & Analysis APIs', () => {
  const users = new Map<string, UserRecord>();
  const files = new Map<string, FileRecord>();
  const analyses = new Map<string, AnalysisDetail>();

  const userAId = crypto.randomUUID();
  const userBId = crypto.randomUUID();
  const csrfToken = 'test-csrf-token-value-123456';
  const tokenA = signAccessToken({ sub: userAId, role: 'USER', familyId: crypto.randomUUID() });
  const tokenB = signAccessToken({ sub: userBId, role: 'USER', familyId: crypto.randomUUID() });

  const app = createApp();

  beforeEach(() => {
    users.clear();
    files.clear();
    analyses.clear();
    vi.restoreAllMocks();

    const now = new Date().toISOString();
    users.set(userAId, {
      id: userAId,
      name: 'User A',
      email: 'a@example.com',
      passwordHash: 'hash',
      role: 'USER',
      status: 'ACTIVE',
      createdAt: now,
      updatedAt: now,
    });
    users.set(userBId, {
      id: userBId,
      name: 'User B',
      email: 'b@example.com',
      passwordHash: 'hash',
      role: 'USER',
      status: 'ACTIVE',
      createdAt: now,
      updatedAt: now,
    });

    vi.spyOn(logRepository, 'record').mockResolvedValue(undefined);
    vi.spyOn(userRepository, 'findById').mockImplementation(async (id) => users.get(id) ?? null);

    vi.spyOn(fileRepository, 'create').mockImplementation(async (input) => {
      const rec: FileRecord = {
        id: crypto.randomUUID(),
        ...input,
        createdAt: new Date().toISOString(),
      };
      files.set(rec.id, rec);
      return rec;
    });

    vi.spyOn(fileRepository, 'findByIdForUser').mockImplementation(async (id, userId) => {
      const f = files.get(id);
      return f && f.userId === userId ? f : null;
    });

    vi.spyOn(analysisRepository, 'create').mockImplementation(async (input) => {
      const id = crypto.randomUUID();
      const nowIso = new Date().toISOString();
      const detail: AnalysisDetail = {
        id,
        userId: input.userId,
        fileId: input.fileId,
        filename: input.filename,
        fileType: input.fileType,
        fileSizeBytes: input.fileSizeBytes,
        status: 'QUEUED',
        createdAt: nowIso,
        completedAt: null,
        stages: [],
        currentStage: null,
        overallSummary: null,
        error: null,
      };
      analyses.set(id, detail);
      return detail;
    });

    vi.spyOn(analysisRepository, 'findByIdForUser').mockImplementation(async (id, userId) => {
      const a = analyses.get(id);
      return a && a.userId === userId ? a : null;
    });

    vi.spyOn(analysisRepository, 'listForUser').mockImplementation(async (userId, q) => {
      let items: AnalysisSummary[] = [...analyses.values()].filter((a) => a.userId === userId);
      if (q.status) items = items.filter((a) => a.status === q.status);
      if (q.search) items = items.filter((a) => a.filename.toLowerCase().includes(q.search!.toLowerCase()));
      const total = items.length;
      return {
        items: items.slice((q.page - 1) * q.pageSize, q.page * q.pageSize),
        pagination: {
          page: q.page,
          pageSize: q.pageSize,
          total,
          totalPages: total === 0 ? 0 : Math.ceil(total / q.pageSize),
        },
      };
    });

    vi.spyOn(analysisRepository, 'requestCancel').mockImplementation(async (id, userId) => {
      const a = analyses.get(id);
      if (!a || a.userId !== userId) return null;
      a.status = 'CANCELED';
      return 'CANCELED';
    });
  });

  afterAll(async () => {
    const dir = path.resolve(config.UPLOAD_DIR);
    try {
      const entries = await fs.readdir(dir);
      await Promise.all(entries.map((e) => fs.unlink(path.join(dir, e))));
    } catch {
      // ignore if directory was never created
    }
  });

  it('uploads a valid PNG and creates an analysis', async () => {
    const up = await request(app)
      .post('/api/v1/files/upload')
      .set('Cookie', [`access_token=${tokenA}`, `csrf_token=${csrfToken}`])
      .set('X-CSRF-Token', csrfToken)
      .attach('file', VALID_PNG, { filename: 'sample.png', contentType: 'image/png' });

    expect(up.status).toBe(201);
    expect(up.body.data.fileId).toBeTruthy();
    expect(up.body.data.filename).toBe('sample.png');

    const create = await request(app)
      .post('/api/v1/analysis')
      .set('Cookie', [`access_token=${tokenA}`, `csrf_token=${csrfToken}`])
      .set('X-CSRF-Token', csrfToken)
      .send({ fileId: up.body.data.fileId });

    expect(create.status).toBe(201);
    expect(create.body.data.id).toBeTruthy();
  });

  it('rejects fake magic bytes, extension mismatch, double extensions, empty files, and path traversal', async () => {
    const beforeCount = (await fs.readdir(path.resolve(config.UPLOAD_DIR)).catch(() => [])).length;

    const fakePng = await request(app)
      .post('/api/v1/files/upload')
      .set('Cookie', [`access_token=${tokenA}`, `csrf_token=${csrfToken}`])
      .set('X-CSRF-Token', csrfToken)
      .attach('file', Buffer.from('not a real png file'), { filename: 'fake.png', contentType: 'image/png' });
    expect(fakePng.status).toBe(422);
    expect(fakePng.body.code).toBe('INVALID_FILE_SIGNATURE');

    const mismatch = await request(app)
      .post('/api/v1/files/upload')
      .set('Cookie', [`access_token=${tokenA}`, `csrf_token=${csrfToken}`])
      .set('X-CSRF-Token', csrfToken)
      .attach('file', VALID_JPEG, { filename: 'actually-jpeg.png', contentType: 'image/png' });
    expect(mismatch.status).toBe(422);
    expect(mismatch.body.code).toBe('EXTENSION_SIGNATURE_MISMATCH');

    const doubleExt = await request(app)
      .post('/api/v1/files/upload')
      .set('Cookie', [`access_token=${tokenA}`, `csrf_token=${csrfToken}`])
      .set('X-CSRF-Token', csrfToken)
      .attach('file', VALID_PNG, { filename: 'evil.php.png', contentType: 'image/png' });
    expect(doubleExt.status).toBe(422);
    expect(doubleExt.body.code).toBe('INVALID_EXTENSION');

    const empty = await request(app)
      .post('/api/v1/files/upload')
      .set('Cookie', [`access_token=${tokenA}`, `csrf_token=${csrfToken}`])
      .set('X-CSRF-Token', csrfToken)
      .attach('file', Buffer.alloc(0), { filename: 'empty.png', contentType: 'image/png' });
    expect(empty.status).toBe(422);

    const traversal = await request(app)
      .post('/api/v1/files/upload')
      .set('Cookie', [`access_token=${tokenA}`, `csrf_token=${csrfToken}`])
      .set('X-CSRF-Token', csrfToken)
      .attach('file', VALID_PNG, { filename: '..evil.png', contentType: 'image/png' });
    expect(traversal.status).toBe(422);

    expect(() => validateOriginalFilename('../../etc/passwd.png')).toThrow();
    expect(() => validateOriginalFilename('..\\..\\evil.png')).toThrow();

    // Verify rejected uploads did not leave orphan files on disk
    const uploadEntries = await fs.readdir(path.resolve(config.UPLOAD_DIR)).catch(() => []);
    expect(uploadEntries.length).toBe(beforeCount);
  });

  it('prevents cross-user file and analysis access with 404', async () => {
    const up = await request(app)
      .post('/api/v1/files/upload')
      .set('Cookie', [`access_token=${tokenA}`, `csrf_token=${csrfToken}`])
      .set('X-CSRF-Token', csrfToken)
      .attach('file', VALID_PNG, { filename: 'secret.png', contentType: 'image/png' });

    const crossAnalysis = await request(app)
      .post('/api/v1/analysis')
      .set('Cookie', [`access_token=${tokenB}`, `csrf_token=${csrfToken}`])
      .set('X-CSRF-Token', csrfToken)
      .send({ fileId: up.body.data.fileId });
    expect(crossAnalysis.status).toBe(404);

    const ownedAnalysis = await request(app)
      .post('/api/v1/analysis')
      .set('Cookie', [`access_token=${tokenA}`, `csrf_token=${csrfToken}`])
      .set('X-CSRF-Token', csrfToken)
      .send({ fileId: up.body.data.fileId });

    const crossGet = await request(app)
      .get(`/api/v1/analysis/${ownedAnalysis.body.data.id}`)
      .set('Cookie', [`access_token=${tokenB}`]);
    expect(crossGet.status).toBe(404);

    const crossCancel = await request(app)
      .post(`/api/v1/analysis/${ownedAnalysis.body.data.id}/cancel`)
      .set('Cookie', [`access_token=${tokenB}`, `csrf_token=${csrfToken}`])
      .set('X-CSRF-Token', csrfToken);
    expect(crossCancel.status).toBe(404);
  });

  it('validates analysis list query parameters and rejects unknown params with 422', async () => {
    const badSort = await request(app)
      .get('/api/v1/analysis/history?sortBy=password_hash')
      .set('Cookie', [`access_token=${tokenA}`]);
    expect(badSort.status).toBe(422);

    const unknownParam = await request(app)
      .get('/api/v1/analysis/history?injected=1')
      .set('Cookie', [`access_token=${tokenA}`]);
    expect(unknownParam.status).toBe(422);

    const ok = await request(app)
      .get('/api/v1/analysis/history?page=1&pageSize=10&sortBy=createdAt&sortDir=desc')
      .set('Cookie', [`access_token=${tokenA}`]);
    expect(ok.status).toBe(200);
    expect(ok.body.data).toHaveProperty('items');
    expect(ok.body.data).toHaveProperty('pagination');
  });
});
