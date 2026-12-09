import { client, unwrapData } from '@/api/client';

export type ResultCategory = 'metadata' | 'hidden_data' | 'integrity' | 'embedded_files' | string;

export interface ToolResult {
  tool: string;
  category: ResultCategory;
  status: 'completed' | 'failed' | 'skipped' | 'not_installed' | string;
  summary?: string | null;
  findings?: string[];
  rawOutput?: string | null;
  durationMs?: number | null;
}

export interface AnalysisResults {
  analysisId: string;
  filename: string;
  status: string;
  completedAt?: string | null;
  overallSummary?: string | null;
  tools: ToolResult[];
}

export const resultsApi = {
  get: (id: string, signal?: AbortSignal) =>
    unwrapData<AnalysisResults>(client.get(`/analysis/${encodeURIComponent(id)}/results`, { signal })),
};
