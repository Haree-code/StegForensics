import { fileRepository } from '../repositories/file.repository.js';
import {
  analysisRepository,
  type AnalysisDetail,
  type AnalysisListQuery,
  type AnalysisResultsResponse,
  type AnalysisStatus,
  type AnalysisSummary,
} from '../repositories/analysis.repository.js';
import { logRepository } from '../repositories/log.repository.js';
import type { PaginationMeta } from '../utils/envelope.js';
import { notFoundError } from '../utils/errors.js';

type EnqueueHook = (analysisId: string) => void;
type CancelHook = (analysisId: string) => void;
let enqueueHook: EnqueueHook | null = null;
let cancelHook: CancelHook | null = null;

export function registerAnalysisEnqueueHook(hook: EnqueueHook | null): void {
  enqueueHook = hook;
}

export function registerAnalysisCancelHook(hook: CancelHook | null): void {
  cancelHook = hook;
}

export const analysisService = {
  async create(input: { userId: string; userEmail: string; fileId: string }): Promise<{ id: string }> {
    const file = await fileRepository.findByIdForUser(input.fileId, input.userId);
    if (!file) {
      throw notFoundError('File not found');
    }

    const analysis = await analysisRepository.create({
      userId: input.userId,
      fileId: file.id,
      filename: file.originalFilename,
      fileType: file.detectedType,
      fileSizeBytes: file.sizeBytes,
    });

    await logRepository.record({
      level: 'INFO',
      action: 'ANALYSIS_CREATED',
      actor: input.userEmail,
      userId: input.userId,
      detail: `Created analysis ${analysis.id} for ${file.originalFilename}`,
    });

    enqueueHook?.(analysis.id);
    return { id: analysis.id };
  },

  async list(
    userId: string,
    query: AnalysisListQuery,
  ): Promise<{ items: AnalysisSummary[]; pagination: PaginationMeta }> {
    return analysisRepository.listForUser(userId, query);
  },

  async getById(id: string, userId: string): Promise<AnalysisDetail> {
    const detail = await analysisRepository.findByIdForUser(id, userId);
    if (!detail) {
      throw notFoundError('Analysis not found');
    }
    return detail;
  },

  async getResults(id: string, userId: string): Promise<AnalysisResultsResponse> {
    const results = await analysisRepository.getResultsForUser(id, userId);
    if (!results) {
      throw notFoundError('Analysis not found');
    }
    return results;
  },

  async cancel(id: string, userId: string, userEmail: string): Promise<{ status: AnalysisStatus }> {
    const status = await analysisRepository.requestCancel(id, userId);
    if (!status) {
      throw notFoundError('Analysis not found');
    }

    cancelHook?.(id);

    await logRepository.record({
      level: 'INFO',
      action: 'ANALYSIS_CANCELED',
      actor: userEmail,
      userId,
      detail: `Requested cancellation for analysis ${id}`,
    });

    return { status };
  },
};
