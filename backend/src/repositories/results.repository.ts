import { query, withTransaction } from '../db/pool.js';
import type {
  FindingConfidence,
  FindingSeverity,
  ToolResultItem,
  ToolRunStatus,
} from '../forensic/types.js';

export type ResultCategory = 'metadata' | 'hidden_data' | 'integrity' | 'embedded_files';
export type ResultStatus = ToolRunStatus;
type DbResultStatus = 'completed' | 'failed' | 'skipped' | 'not_installed';

export interface ToolResultDto {
  tool: string;
  category: ResultCategory;
  status: ResultStatus;
  summary: string | null;
  findings: string[];
  rawOutput: string | null;
  durationMs: number | null;
  severity?: FindingSeverity;
  confidence?: FindingConfidence;
  evidence?: string[];
  offsets?: number[];
  toolAvailable?: boolean;
  error?: string | null;
}

interface AnalysisResultRow {
  id: string;
  analysis_id: string;
  tool_name: string;
  category: ResultCategory;
  status: DbResultStatus;
  summary: string | null;
  result_json: Record<string, unknown>;
  duration_ms: number | null;
  created_at: Date | string;
}

function toDbResultStatus(status: ToolRunStatus): DbResultStatus {
  if (status === 'timeout') return 'failed';
  if (status === 'cancelled') return 'skipped';
  return status;
}

function mapToolResult(row: AnalysisResultRow): ToolResultDto {
  const json = row.result_json ?? {};
  const findings = Array.isArray(json.findings)
    ? json.findings.filter((f): f is string => typeof f === 'string')
    : [];
  const rawOutput = typeof json.rawOutput === 'string' ? json.rawOutput : null;
  const executionStatus =
    typeof json.executionStatus === 'string' ? (json.executionStatus as ToolRunStatus) : row.status;

  return {
    tool: row.tool_name,
    category: row.category,
    status: executionStatus,
    summary: row.summary,
    findings,
    rawOutput,
    durationMs: row.duration_ms,
    severity: typeof json.severity === 'string' ? (json.severity as FindingSeverity) : undefined,
    confidence: typeof json.confidence === 'string' ? (json.confidence as FindingConfidence) : undefined,
    evidence: Array.isArray(json.evidence)
      ? json.evidence.filter((e): e is string => typeof e === 'string')
      : undefined,
    offsets: Array.isArray(json.offsets)
      ? json.offsets.filter((o): o is number => typeof o === 'number')
      : undefined,
    toolAvailable: typeof json.toolAvailable === 'boolean' ? json.toolAvailable : undefined,
    error: typeof json.error === 'string' || json.error === null ? json.error : undefined,
  };
}

export const resultsRepository = {
  async saveForAnalysis(analysisId: string, tools: ToolResultItem[]): Promise<void> {
    await withTransaction(async (client) => {
      for (const tool of tools) {
        await client.query(
          `INSERT INTO analysis_results (
            analysis_id, tool_name, category, status, summary, result_json, duration_ms
          ) VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7)
          ON CONFLICT (analysis_id, tool_name) DO UPDATE SET
            category = EXCLUDED.category,
            status = EXCLUDED.status,
            summary = EXCLUDED.summary,
            result_json = EXCLUDED.result_json,
            duration_ms = EXCLUDED.duration_ms`,
          [
            analysisId,
            tool.tool,
            tool.category,
            toDbResultStatus(tool.status),
            tool.summary,
            JSON.stringify({
              executionStatus: tool.status,
              findings: tool.findings,
              rawOutput: tool.rawOutput,
              severity: tool.severity,
              confidence: tool.confidence,
              evidence: tool.evidence,
              offsets: tool.offsets,
              toolAvailable: tool.toolAvailable,
              error: tool.error ?? null,
            }),
            tool.durationMs,
          ],
        );
      }

      await client.query(
        `UPDATE analyses
         SET status = 'completed', completed_at = now()
         WHERE id = $1 AND status <> 'cancelled'`,
        [analysisId],
      );
    });
  },

  async findByAnalysisForUser(analysisId: string, userId: string): Promise<ToolResultDto[]> {
    const res = await query<AnalysisResultRow>(
      `SELECT r.*
       FROM analysis_results r
       INNER JOIN analyses a ON a.id = r.analysis_id
       WHERE r.analysis_id = $1 AND a.user_id = $2
       ORDER BY r.created_at ASC, r.tool_name ASC`,
      [analysisId, userId],
    );
    return res.rows.map(mapToolResult);
  },
};
