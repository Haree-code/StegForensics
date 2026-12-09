import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../src/app.js';
import { userRepository, type UserRecord } from '../src/repositories/user.repository.js';
import { analysisRepository, type AnalysisResultsResponse } from '../src/repositories/analysis.repository.js';
import { fileRepository } from '../src/repositories/file.repository.js';
import { statsAndAdminRepository } from '../src/repositories/statsAndAdmin.repository.js';
import { logRepository } from '../src/repositories/log.repository.js';
import { signAccessToken } from '../src/utils/tokens.js';

describe('B6 Reports, Statistics, and Administration', () => {
  const users = new Map<string, UserRecord>();
  const resultsMap = new Map<string, { userId: string; data: AnalysisResultsResponse }>();

  const regularId = crypto.randomUUID();
  const adminId = crypto.randomUUID();
  const csrf = 'csrf-b6-token-123456';
  const regularToken = signAccessToken({ sub: regularId, role: 'USER', familyId: crypto.randomUUID() });
  const adminToken = signAccessToken({ sub: adminId, role: 'ADMIN', familyId: crypto.randomUUID() });

  const app = createApp();

  beforeEach(() => {
    users.clear();
    resultsMap.clear();
    vi.restoreAllMocks();

    const now = new Date().toISOString();
    users.set(regularId, {
      id: regularId,
      name: 'Regular',
      email: 'user@example.com',
      passwordHash: 'hash',
      role: 'USER',
      status: 'ACTIVE',
      createdAt: now,
      updatedAt: now,
    });
    users.set(adminId, {
      id: adminId,
      name: 'Admin',
      email: 'admin@example.com',
      passwordHash: 'hash',
      role: 'ADMIN',
      status: 'ACTIVE',
      createdAt: now,
      updatedAt: now,
    });

    vi.spyOn(logRepository, 'record').mockResolvedValue(undefined);
    vi.spyOn(userRepository, 'findById').mockImplementation(async (id) => users.get(id) ?? null);
    vi.spyOn(userRepository, 'updateRoleAndStatus').mockImplementation(async (id, updates) => {
      const u = users.get(id);
      if (!u) return null;
      const next: UserRecord = {
        ...u,
        role: updates.role ?? u.role,
        status: updates.status ?? u.status,
      };
      users.set(id, next);
      return next;
    });

    vi.spyOn(analysisRepository, 'getResultsForUser').mockImplementation(async (id, userId) => {
      const item = resultsMap.get(id);
      return item && item.userId === userId ? item.data : null;
    });
  });

  it('exports PDF and JSON reports for owner and returns 404 for another user', async () => {
    const analysisId = crypto.randomUUID();
    resultsMap.set(analysisId, {
      userId: regularId,
      data: {
        analysisId,
        filename: 'evidence.png',
        status: 'COMPLETED',
        completedAt: new Date().toISOString(),
        overallSummary: 'Identified format: PNG.',
        tools: [
          {
            tool: 'native:png-crc',
            category: 'integrity',
            status: 'completed',
            summary: 'All 3 PNG chunk CRCs verified',
            findings: [],
            rawOutput: 'IHDR OK',
            durationMs: 2,
          },
        ],
      },
    });

    const pdfRes = await request(app)
      .get(`/api/v1/reports/analysis/${analysisId}?format=pdf`)
      .set('Cookie', [`access_token=${regularToken}`])
      .buffer(true)
      .parse((res, cb) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () => cb(null, Buffer.concat(chunks)));
      });
    expect(pdfRes.status).toBe(200);
    expect(pdfRes.headers['content-type']).toContain('application/pdf');
    expect(pdfRes.headers['content-disposition']).toContain(`analysis-${analysisId}-report.pdf`);
    expect((pdfRes.body as Buffer).subarray(0, 5).toString('ascii')).toBe('%PDF-');

    const jsonRes = await request(app)
      .get(`/api/v1/reports/analysis/${analysisId}?format=json`)
      .set('Cookie', [`access_token=${regularToken}`]);
    expect(jsonRes.status).toBe(200);
    expect(jsonRes.headers['content-type']).toContain('application/json');
    const parsed = JSON.parse(jsonRes.text) as AnalysisResultsResponse;
    expect(parsed.analysisId).toBe(analysisId);

    const crossRes = await request(app)
      .get(`/api/v1/reports/analysis/${analysisId}?format=json`)
      .set('Cookie', [`access_token=${adminToken}`]);
    expect(crossRes.status).toBe(404);

    const badFormat = await request(app)
      .get(`/api/v1/reports/analysis/${analysisId}?format=xml`)
      .set('Cookie', [`access_token=${regularToken}`]);
    expect(badFormat.status).toBe(422);
  });

  it('returns user dashboard statistics from repository aggregates', async () => {
    vi.spyOn(statsAndAdminRepository, 'getUserDashboardStats').mockResolvedValueOnce({
      totalAnalyses: 0,
      pendingAnalyses: 0,
      completedAnalyses: 0,
      failedAnalyses: 0,
      recentAnalyses: [],
    });

    const res = await request(app)
      .get('/api/v1/dashboard/stats')
      .set('Cookie', [`access_token=${regularToken}`]);

    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({
      totalAnalyses: 0,
      pendingAnalyses: 0,
      completedAnalyses: 0,
      failedAnalyses: 0,
      recentAnalyses: [],
    });
  });

  it('enforces ADMIN role on all /admin/* endpoints and validates queries/mutations', async () => {
    const userDenied = await request(app)
      .get('/api/v1/admin/dashboard')
      .set('Cookie', [`access_token=${regularToken}`]);
    expect(userDenied.status).toBe(403);

    const userUsersDenied = await request(app)
      .get('/api/v1/admin/users')
      .set('Cookie', [`access_token=${regularToken}`]);
    expect(userUsersDenied.status).toBe(403);

    vi.spyOn(statsAndAdminRepository, 'getAdminDashboardStats').mockResolvedValueOnce({
      totalUsers: 2,
      totalAnalyses: 0,
      activeAnalyses: 0,
      completedAnalyses: 0,
      failedAnalyses: 0,
    });

    const adminDash = await request(app)
      .get('/api/v1/admin/dashboard')
      .set('Cookie', [`access_token=${adminToken}`]);
    expect(adminDash.status).toBe(200);
    expect(adminDash.body.data.totalUsers).toBe(2);

    const badLogLevel = await request(app)
      .get('/api/v1/admin/logs?level=CRITICAL')
      .set('Cookie', [`access_token=${adminToken}`]);
    expect(badLogLevel.status).toBe(422);

    vi.spyOn(statsAndAdminRepository, 'listLogs').mockResolvedValueOnce({
      items: [],
      pagination: { page: 1, pageSize: 20, total: 0, totalPages: 0 },
    });
    const logsOk = await request(app)
      .get('/api/v1/admin/logs?level=INFO')
      .set('Cookie', [`access_token=${adminToken}`]);
    expect(logsOk.status).toBe(200);

    // Self-modification blocked
    const selfMod = await request(app)
      .patch(`/api/v1/admin/users/${adminId}`)
      .set('Cookie', [`access_token=${adminToken}`, `csrf_token=${csrf}`])
      .set('X-CSRF-Token', csrf)
      .send({ role: 'USER' });
    expect(selfMod.status).toBe(422);

    // Valid role update
    const roleUpdate = await request(app)
      .patch(`/api/v1/admin/users/${regularId}`)
      .set('Cookie', [`access_token=${adminToken}`, `csrf_token=${csrf}`])
      .set('X-CSRF-Token', csrf)
      .send({ role: 'ADMIN' });
    expect(roleUpdate.status).toBe(200);
    expect(roleUpdate.body.data.role).toBe('ADMIN');
  });

  it('generates multi-page professional PDF with thumbnail, long hashes, large findings, missing tools, and redaction', async () => {
    const analysisId = crypto.randomUUID();
    const fileId = crypto.randomUUID();
    const longFilename = `forensic_evidence_${'x'.repeat(90)}_sample.png`;
    const tmpThumb = path.join(os.tmpdir(), `thumb-${crypto.randomUUID()}.png`);
    // Minimal valid 1x1 PNG
    await fs.writeFile(
      tmpThumb,
      Buffer.from(
        '89504e470d0a1a0a0000000d4948445200000001000000010802000000907753de0000000c4944415408d763f8ffff3f0005fe02fea73581840000000049454e44ae426082',
        'hex',
      ),
    );

    try {
      resultsMap.set(analysisId, {
        userId: regularId,
        data: {
          analysisId,
          filename: longFilename,
          status: 'COMPLETED',
          completedAt: new Date().toISOString(),
          overallSummary: 'Identified format: PNG. CRITICAL: 1 tool(s) detected sensitive material.',
          tools: [
            {
              tool: 'native:magic-bytes',
              category: 'integrity',
              status: 'completed',
              summary: 'Verified PNG magic-byte header',
              findings: ['Matched PNG signature (image/png)'],
              rawOutput: null,
              durationMs: 1,
              severity: 'informational',
              confidence: 'high',
            },
            {
              tool: 'native:png-chunks',
              category: 'metadata',
              status: 'completed',
              summary: 'Parsed 4 PNG chunks',
              findings: [
                'PNG tEXt "Secret" at offset 64: -----BEGIN PRIVATE KEY----- SYNTHETIC_UNREDACTED_BODY_SHOULD_BE_MASKED',
                ...Array.from({ length: 30 }, (_, idx) => `Detailed chunk observation #${idx + 1} at offset ${100 + idx * 16}`),
              ],
              rawOutput: null,
              durationMs: 4,
              severity: 'critical',
              confidence: 'confirmed',
              offsets: [64, 100],
            },
            {
              tool: 'zsteg',
              category: 'hidden_data',
              status: 'not_installed',
              summary: 'Required forensic tool is unavailable',
              findings: [],
              rawOutput: null,
              durationMs: 0,
              severity: 'informational',
              toolAvailable: false,
            },
            {
              tool: 'binwalk',
              category: 'embedded_files',
              status: 'timeout',
              summary: 'binwalk timed out after 30000ms',
              findings: [],
              rawOutput: null,
              durationMs: 30000,
              severity: 'informational',
              error: 'binwalk timed out after 30000ms',
            },
          ],
        },
      });

      vi.spyOn(analysisRepository, 'findByIdForUser').mockResolvedValueOnce({
        id: analysisId,
        userId: regularId,
        fileId,
        filename: longFilename,
        status: 'COMPLETED',
        fileType: 'png',
        fileSizeBytes: 123456,
        createdAt: new Date().toISOString(),
        completedAt: new Date().toISOString(),
        stages: [],
        currentStage: null,
        overallSummary: null,
        error: null,
      });

      vi.spyOn(fileRepository, 'findByIdForUser').mockResolvedValueOnce({
        id: fileId,
        userId: regularId,
        originalFilename: longFilename,
        storedFilename: path.basename(tmpThumb),
        storagePath: tmpThumb,
        mimeType: 'image/png',
        detectedType: 'png',
        sizeBytes: 123456,
        sha256: 'a'.repeat(64),
        createdAt: new Date().toISOString(),
      });

      const pdfRes = await request(app)
        .get(`/api/v1/reports/analysis/${analysisId}?format=pdf`)
        .set('Cookie', [`access_token=${regularToken}`])
        .buffer(true)
        .parse((res, cb) => {
          const chunks: Buffer[] = [];
          res.on('data', (c: Buffer) => chunks.push(c));
          res.on('end', () => cb(null, Buffer.concat(chunks)));
        });

      expect(pdfRes.status).toBe(200);
      const buf = pdfRes.body as Buffer;
      expect(buf.subarray(0, 5).toString('ascii')).toBe('%PDF-');
      expect(buf.length).toBeGreaterThan(3000);
      // Verify multi-page PDF (/Type /Page entries > 1)
      const pageMatches = buf.toString('latin1').match(/\/Type\s*\/Page\b/g) ?? [];
      expect(pageMatches.length).toBeGreaterThanOrEqual(2);
      // Verify unredacted synthetic secret never appears raw in PDF
      expect(buf.toString('latin1')).not.toContain('SYNTHETIC_UNREDACTED_BODY_SHOULD_BE_MASKED');

      // Also test empty tools list edge case
      const emptyId = crypto.randomUUID();
      resultsMap.set(emptyId, {
        userId: regularId,
        data: {
          analysisId: emptyId,
          filename: 'empty-tools.png',
          status: 'QUEUED',
          completedAt: null,
          overallSummary: null,
          tools: [],
        },
      });
      const emptyPdf = await request(app)
        .get(`/api/v1/reports/analysis/${emptyId}?format=pdf`)
        .set('Cookie', [`access_token=${regularToken}`])
        .buffer(true)
        .parse((res, cb) => {
          const chunks: Buffer[] = [];
          res.on('data', (c: Buffer) => chunks.push(c));
          res.on('end', () => cb(null, Buffer.concat(chunks)));
        });
      expect(emptyPdf.status).toBe(200);
      expect((emptyPdf.body as Buffer).subarray(0, 5).toString('ascii')).toBe('%PDF-');
    } finally {
      await fs.unlink(tmpThumb).catch(() => undefined);
    }
  });
});
