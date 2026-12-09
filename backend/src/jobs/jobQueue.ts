import fs from 'node:fs/promises';
import path from 'node:path';
import { config } from '../config/env.js';
import { logger } from '../config/logger.js';
import { runForensicPipeline } from '../forensic/orchestrator/orchestrator.js';
import { analysisRepository } from '../repositories/analysis.repository.js';
import { fileRepository } from '../repositories/file.repository.js';
import { logRepository } from '../repositories/log.repository.js';
import { analysisEventBus } from './eventBus.js';

const STAGE_ORDER: Record<string, number> = {
  identification: 1,
  native_analysis: 2,
  external_tools: 3,
  aggregation: 4,
};

export class JobQueue {
  private readonly pending: string[] = [];
  private readonly active = new Map<string, AbortController>();
  private readonly timedOut = new Set<string>();
  private pollTimer: NodeJS.Timeout | null = null;
  private cleanupTimer: NodeJS.Timeout | null = null;
  private running = false;

  start(): void {
    if (this.running) return;
    this.running = true;
    this.pollTimer = setInterval(() => {
      void this.pollDatabase();
    }, 5_000);
    this.cleanupTimer = setInterval(() => {
      void this.cleanupExpiredTempFiles();
    }, 60 * 60 * 1000);
  }

  stop(): void {
    this.running = false;
    if (this.pollTimer) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
    if (this.cleanupTimer) {
      clearInterval(this.cleanupTimer);
      this.cleanupTimer = null;
    }
    for (const ac of this.active.values()) {
      ac.abort();
    }
    this.active.clear();
    this.pending.length = 0;
  }

  enqueue(analysisId: string): void {
    if (this.active.has(analysisId) || this.pending.includes(analysisId)) {
      return;
    }
    this.pending.push(analysisId);
    this.drain();
  }

  cancel(analysisId: string): boolean {
    const idx = this.pending.indexOf(analysisId);
    if (idx !== -1) {
      this.pending.splice(idx, 1);
    }
    const controller = this.active.get(analysisId);
    if (controller) {
      controller.abort();
      return true;
    }
    return false;
  }

  getActiveCount(): number {
    return this.active.size;
  }

  private drain(): void {
    while (this.active.size < config.JOB_CONCURRENCY && this.pending.length > 0) {
      const nextId = this.pending.shift()!;
      if (!this.active.has(nextId)) {
        void this.executeJob(nextId);
      }
    }
  }

  private async pollDatabase(): Promise<void> {
    if (!this.running || this.active.size >= config.JOB_CONCURRENCY) return;
    try {
      while (this.active.size < config.JOB_CONCURRENCY) {
        const claimed = await analysisRepository.claimNextQueued();
        if (!claimed) break;
        void this.executeJob(claimed.id, true);
      }
    } catch (err) {
      logger.error({ err }, 'Error polling queued analysis jobs');
    }
  }

  async executeJob(analysisId: string, alreadyClaimed = false): Promise<void> {
    const controller = new AbortController();
    this.active.set(analysisId, controller);

    const timeoutHandle = setTimeout(() => {
      this.timedOut.add(analysisId);
      controller.abort();
    }, config.JOB_TIMEOUT_MS);

    try {
      if (!alreadyClaimed) {
        const claimed = await analysisRepository.markProcessing(analysisId);
        if (!claimed) {
          return;
        }
      }

      const analysis = await analysisRepository.findByIdSystem(analysisId);
      if (!analysis || analysis.status === 'CANCELED') {
        return;
      }

      const file = await fileRepository.findById(analysis.fileId);
      if (!file) {
        throw new Error('Uploaded file record not found');
      }

      const result = await runForensicPipeline({
        filePath: file.storagePath,
        originalFilename: file.originalFilename,
        signal: controller.signal,
        onStage: async (update) => {
          const seq = STAGE_ORDER[update.stage] ?? 99;
          await analysisRepository.upsertStage({
            analysisId,
            name: update.stage,
            status: update.status,
            detail: update.detail ?? null,
            seq,
          });
          const event = await analysisRepository.appendEvent(analysisId, 'message', {
            stage: update.stage,
            status: update.status,
            detail: update.detail ?? null,
          });
          analysisEventBus.emitAnalysisEvent(event);
        },
      });

      await analysisRepository.saveResults(analysisId, result.overallSummary, result.tools);
      const doneEvent = await analysisRepository.appendEvent(analysisId, 'done', {});
      analysisEventBus.emitAnalysisEvent(doneEvent);
    } catch (err) {
      const isTimeout = this.timedOut.has(analysisId);
      const isAbort = err instanceof Error && err.name === 'AbortError';
      const message = isTimeout
        ? `Analysis timed out after ${config.JOB_TIMEOUT_MS}ms`
        : isAbort
          ? 'Analysis canceled'
          : err instanceof Error
            ? err.message
            : 'Analysis failed unexpectedly';

      if (isTimeout || !isAbort) {
        await analysisRepository.markFailed(analysisId, message).catch((e) => {
          logger.error({ err: e, analysisId }, 'Failed to mark analysis as FAILED');
        });
        await logRepository
          .record({
            level: 'ERROR',
            action: 'ANALYSIS_JOB_FAILED',
            detail: `${analysisId}: ${message}`,
          })
          .catch(() => undefined);
      }

      const errEvent = await analysisRepository
        .appendEvent(analysisId, 'message', { error: message })
        .catch(() => null);
      if (errEvent) analysisEventBus.emitAnalysisEvent(errEvent);

      const doneEvent = await analysisRepository
        .appendEvent(analysisId, 'done', {})
        .catch(() => null);
      if (doneEvent) analysisEventBus.emitAnalysisEvent(doneEvent);
    } finally {
      clearTimeout(timeoutHandle);
      this.timedOut.delete(analysisId);
      this.active.delete(analysisId);
      this.drain();
    }
  }

  async cleanupExpiredTempFiles(maxAgeMs = 24 * 60 * 60 * 1000): Promise<number> {
    const dir = path.resolve(config.UPLOAD_DIR);
    let removed = 0;
    try {
      const entries = await fs.readdir(dir);
      const cutoff = Date.now() - maxAgeMs;
      for (const name of entries) {
        if (!name.endsWith('.tmp')) continue;
        const full = path.join(dir, name);
        const stat = await fs.stat(full);
        if (stat.mtimeMs < cutoff) {
          await fs.unlink(full).catch(() => undefined);
          removed += 1;
        }
      }
    } catch {
      // upload dir may not exist yet
    }
    return removed;
  }
}

export const jobQueue = new JobQueue();
