import { describe, it, expect, vi, beforeEach, afterAll } from 'vitest';
import request from 'supertest';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../src/app.js';
import { JobQueue } from '../src/jobs/jobQueue.js';
import * as orchestratorModule from '../src/forensic/orchestrator/orchestrator.js';
import { userRepository, type UserRecord } from '../src/repositories/user.repository.js';
import { fileRepository, type FileRecord } from '../src/repositories/file.repository.js';
import {
  analysisRepository,
  type AnalysisDetail,
  type AnalysisEventRecord,
} from '../src/repositories/analysis.repository.js';
import { logRepository } from '../src/repositories/log.repository.js';
import { signAccessToken } from '../src/utils/tokens.js';

const VALID_1X1_PNG = (() => {
  const crcTable = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    crcTable[n] = c >>> 0;
  }
  const chunk = (type: string, data: Buffer): Buffer => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length, 0);
    const typeAndData = Buffer.concat([Buffer.from(type, 'ascii'), data]);
    let c = 0xffffffff;
    for (let i = 0; i < typeAndData.length; i++) c = crcTable[(c ^ typeAndData[i]) & 0xff] ^ (c >>> 8);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE((c ^ 0xffffffff) >>> 0, 0);
    return Buffer.concat([len, typeAndData, crc]);
  };
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', Buffer.from('00000001000000010802000000', 'hex')),
    chunk('IDAT', Buffer.from('08d763f8ffff3f0005fe02fe', 'hex')),
    chunk('IEND', Buffer.alloc(0)),
  ]);
})();

describe('B5 Jobs & SSE Real-Time Processing', () => {
  const users = new Map<string, UserRecord>();
  const files = new Map<string, FileRecord>();
  const analyses = new Map<string, AnalysisDetail>();
  const events: AnalysisEventRecord[] = [];
  let nextEventId = 1;
  const tempFiles: string[] = [];

  const userAId = crypto.randomUUID();
  const userBId = crypto.randomUUID();
  const tokenA = signAccessToken({ sub: userAId, role: 'USER', familyId: crypto.randomUUID() });
  const tokenB = signAccessToken({ sub: userBId, role: 'USER', familyId: crypto.randomUUID() });
  const app = createApp();

  beforeEach(() => {
    users.clear();
    files.clear();
    analyses.clear();
    events.length = 0;
    nextEventId = 1;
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
    vi.spyOn(fileRepository, 'findById').mockImplementation(async (id) => files.get(id) ?? null);

    vi.spyOn(analysisRepository, 'findByIdForUser').mockImplementation(async (id, userId) => {
      const a = analyses.get(id);
      return a && a.userId === userId ? a : null;
    });

    vi.spyOn(analysisRepository, 'findByIdSystem').mockImplementation(async (id) => {
      const a = analyses.get(id);
      return a
        ? { id: a.id, userId: a.userId, fileId: a.fileId, filename: a.filename, status: a.status }
        : null;
    });

    vi.spyOn(analysisRepository, 'markProcessing').mockImplementation(async (id) => {
      const a = analyses.get(id);
      if (!a || (a.status !== 'QUEUED' && a.status !== 'PENDING')) return false;
      a.status = 'PROCESSING';
      return true;
    });

    vi.spyOn(analysisRepository, 'upsertStage').mockImplementation(async (input) => {
      const a = analyses.get(input.analysisId);
      if (!a) return;
      const existing = a.stages.find((s) => s.name === input.name);
      if (existing) {
        existing.status = input.status;
        existing.detail = input.detail ?? existing.detail;
      } else {
        a.stages.push({
          name: input.name,
          status: input.status,
          detail: input.detail ?? null,
          startedAt: new Date().toISOString(),
          finishedAt: null,
        });
      }
    });

    vi.spyOn(analysisRepository, 'appendEvent').mockImplementation(async (analysisId, eventType, payload) => {
      const ev: AnalysisEventRecord = {
        id: nextEventId++,
        analysisId,
        eventType,
        stage: eventType === 'done' ? 'done' : String(payload.stage ?? 'progress'),
        status: String(payload.status ?? eventType),
        message: typeof payload.detail === 'string' ? payload.detail : null,
        payload,
        createdAt: new Date().toISOString(),
      };
      events.push(ev);
      return ev;
    });

    vi.spyOn(analysisRepository, 'getEventsAfter').mockImplementation(async (analysisId, afterId) => {
      return events.filter((e) => e.analysisId === analysisId && e.id > afterId);
    });

    vi.spyOn(analysisRepository, 'saveResults').mockImplementation(async (analysisId, summary) => {
      const a = analyses.get(analysisId);
      if (a && a.status !== 'CANCELED') {
        a.status = 'COMPLETED';
        a.overallSummary = summary;
        a.completedAt = new Date().toISOString();
      }
    });

    vi.spyOn(analysisRepository, 'markFailed').mockImplementation(async (analysisId, errMsg) => {
      const a = analyses.get(analysisId);
      if (a && a.status !== 'CANCELED') {
        a.status = 'FAILED';
        a.error = errMsg;
        a.completedAt = new Date().toISOString();
      }
    });
  });

  afterAll(async () => {
    await Promise.all(tempFiles.map((f) => fs.unlink(f).catch(() => undefined)));
  });

  it('executes a queued job, persists stages and events, and marks COMPLETED', async () => {
    const tmpPath = path.join(os.tmpdir(), `stego-job-${crypto.randomUUID()}.png`);
    tempFiles.push(tmpPath);
    await fs.writeFile(tmpPath, VALID_1X1_PNG);

    const fileId = crypto.randomUUID();
    files.set(fileId, {
      id: fileId,
      userId: userAId,
      originalFilename: 'job.png',
      storedFilename: 'job.bin',
      storagePath: tmpPath,
      mimeType: 'image/png',
      detectedType: 'png',
      sizeBytes: VALID_1X1_PNG.length,
      sha256: 'abc',
      createdAt: new Date().toISOString(),
    });

    const analysisId = crypto.randomUUID();
    analyses.set(analysisId, {
      id: analysisId,
      userId: userAId,
      fileId,
      filename: 'job.png',
      fileType: 'png',
      fileSizeBytes: VALID_1X1_PNG.length,
      status: 'QUEUED',
      createdAt: new Date().toISOString(),
      completedAt: null,
      stages: [],
      currentStage: null,
      overallSummary: null,
      error: null,
    });

    const q = new JobQueue();
    await q.executeJob(analysisId);

    const updated = analyses.get(analysisId)!;
    expect(updated.status).toBe('COMPLETED');
    expect(updated.overallSummary).toContain('PNG');
    expect(events.some((e) => e.eventType === 'message')).toBe(true);
    expect(events[events.length - 1].eventType).toBe('done');
  });

  it('aborts an active job on cancel()', async () => {
    const fileId = crypto.randomUUID();
    files.set(fileId, {
      id: fileId,
      userId: userAId,
      originalFilename: 'slow.png',
      storedFilename: 'slow.bin',
      storagePath: '/tmp/slow.bin',
      mimeType: 'image/png',
      detectedType: 'png',
      sizeBytes: 100,
      sha256: 'abc',
      createdAt: new Date().toISOString(),
    });

    const analysisId = crypto.randomUUID();
    analyses.set(analysisId, {
      id: analysisId,
      userId: userAId,
      fileId,
      filename: 'slow.png',
      fileType: 'png',
      fileSizeBytes: 100,
      status: 'QUEUED',
      createdAt: new Date().toISOString(),
      completedAt: null,
      stages: [],
      currentStage: null,
      overallSummary: null,
      error: null,
    });

    vi.spyOn(orchestratorModule, 'runForensicPipeline').mockImplementation(
      ({ signal }) =>
        new Promise((_resolve, reject) => {
          signal?.addEventListener('abort', () => {
            const err = new Error('Aborted');
            err.name = 'AbortError';
            reject(err);
          });
        }),
    );

    const q = new JobQueue();
    const jobPromise = q.executeJob(analysisId);
    await new Promise((r) => setTimeout(r, 20));
    expect(q.cancel(analysisId)).toBe(true);
    await jobPromise;

    expect(analyses.get(analysisId)!.status).not.toBe('COMPLETED');
  });

  it('replays SSE events respecting Last-Event-ID and enforces owner-only access', async () => {
    const analysisId = crypto.randomUUID();
    analyses.set(analysisId, {
      id: analysisId,
      userId: userAId,
      fileId: crypto.randomUUID(),
      filename: 'sse.png',
      fileType: 'png',
      fileSizeBytes: 100,
      status: 'COMPLETED',
      createdAt: new Date().toISOString(),
      completedAt: new Date().toISOString(),
      stages: [],
      currentStage: null,
      overallSummary: 'done',
      error: null,
    });

    events.push(
      {
        id: 1,
        analysisId,
        eventType: 'message',
        stage: 'identification',
        status: 'completed',
        message: 'PNG',
        payload: { stage: 'identification', status: 'completed', detail: 'PNG' },
        createdAt: new Date().toISOString(),
      },
      {
        id: 2,
        analysisId,
        eventType: 'message',
        stage: 'aggregation',
        status: 'completed',
        message: 'Done',
        payload: { stage: 'aggregation', status: 'completed', detail: 'Done' },
        createdAt: new Date().toISOString(),
      },
      {
        id: 3,
        analysisId,
        eventType: 'done',
        stage: 'done',
        status: 'done',
        message: null,
        payload: {},
        createdAt: new Date().toISOString(),
      },
    );

    // Cross-user must receive 404
    const cross = await request(app)
      .get(`/api/v1/analysis/${analysisId}/events`)
      .set('Cookie', [`access_token=${tokenB}`]);
    expect(cross.status).toBe(404);

    // Owner with Last-Event-ID: 1 receives event 2 and event 3 (done), not event 1
    const sseRes = await request(app)
      .get(`/api/v1/analysis/${analysisId}/events`)
      .set('Cookie', [`access_token=${tokenA}`])
      .set('Last-Event-ID', '1');

    expect(sseRes.status).toBe(200);
    expect(sseRes.headers['content-type']).toContain('text/event-stream');
    expect(sseRes.text).not.toContain('identification');
    expect(sseRes.text).toContain('aggregation');
    expect(sseRes.text).toContain('event: done');
  });
});
