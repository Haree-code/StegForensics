import { config } from '../config/env.js';
import { query, withTransaction } from '../db/pool.js';
import type { PaginationMeta } from '../utils/envelope.js';
import { eventsRepository, type AnalysisEventRecord } from './events.repository.js';
import { resultsRepository, type ToolResultDto } from './results.repository.js';

export type DbAnalysisStatus =
  | 'queued'
  | 'running'
  | 'completed'
  | 'failed'
  | 'cancelled'
  | 'timed_out';

export type AnalysisStatus =
  | 'PENDING'
  | 'QUEUED'
  | 'PROCESSING'
  | 'COMPLETED'
  | 'FAILED'
  | 'CANCELED';

export type StageStatus = 'pending' | 'running' | 'completed' | 'failed' | 'skipped';
export type ToolRunStatus = 'completed' | 'failed' | 'skipped' | 'not_installed';

export type { AnalysisEventRecord, ToolResultDto as ToolResultRecord };

export interface AnalysisSummary {
  id: string;
  filename: string;
  status: AnalysisStatus;
  fileType: string;
  fileSizeBytes: number;
  createdAt: string;
  completedAt: string | null;
}

export interface AnalysisStage {
  name: string;
  status: StageStatus;
  startedAt: string | null;
  finishedAt: string | null;
  detail: string | null;
}

export interface AnalysisDetail extends AnalysisSummary {
  userId: string;
  fileId: string;
  stages: AnalysisStage[];
  currentStage: string | null;
  overallSummary: string | null;
  error: string | null;
}

export interface AnalysisResultsResponse {
  analysisId: string;
  filename: string;
  status: AnalysisStatus;
  completedAt: string | null;
  overallSummary: string | null;
  tools: ToolResultDto[];
}

export interface AnalysisListQuery {
  page: number;
  pageSize: number;
  search?: string;
  status?: AnalysisStatus;
  fileType?: string;
  sortBy: 'filename' | 'status' | 'createdAt' | 'completedAt';
  sortDir: 'asc' | 'desc';
}

interface AnalysisRow {
  id: string;
  user_id: string;
  file_id: string | null;
  original_filename: string;
  detected_file_type: string;
  file_size: string | number;
  status: DbAnalysisStatus;
  error_code: string | null;
  started_at: Date | string | null;
  completed_at: Date | string | null;
  expires_at: Date | string;
  created_at: Date | string;
  updated_at: Date | string;
}

const SORT_COLUMN_MAP: Record<AnalysisListQuery['sortBy'], string> = {
  filename: 'original_filename',
  status: 'status',
  createdAt: 'created_at',
  completedAt: 'completed_at',
};

export function fromDbAnalysisStatus(status: DbAnalysisStatus): AnalysisStatus {
  switch (status) {
    case 'queued':
      return 'QUEUED';
    case 'running':
      return 'PROCESSING';
    case 'completed':
      return 'COMPLETED';
    case 'cancelled':
      return 'CANCELED';
    case 'failed':
    case 'timed_out':
      return 'FAILED';
  }
}

export function toDbAnalysisStatusFilter(status: string): DbAnalysisStatus[] {
  switch (status.toUpperCase()) {
    case 'PENDING':
    case 'QUEUED':
      return ['queued'];
    case 'PROCESSING':
      return ['running'];
    case 'COMPLETED':
      return ['completed'];
    case 'CANCELED':
    case 'CANCELLED':
      return ['cancelled'];
    case 'FAILED':
      return ['failed', 'timed_out'];
    default:
      return ['queued'];
  }
}

function mapSummary(row: AnalysisRow): AnalysisSummary {
  return {
    id: row.id,
    filename: row.original_filename,
    status: fromDbAnalysisStatus(row.status),
    fileType: row.detected_file_type,
    fileSizeBytes: Number(row.file_size),
    createdAt: new Date(row.created_at).toISOString(),
    completedAt: row.completed_at ? new Date(row.completed_at).toISOString() : null,
  };
}

function deriveStagesFromEvents(events: AnalysisEventRecord[]): {
  stages: AnalysisStage[];
  currentStage: string | null;
  lastError: string | null;
} {
  const stageMap = new Map<string, AnalysisStage>();
  let currentStage: string | null = null;
  let lastError: string | null = null;

  for (const ev of events) {
    if (ev.stage === 'done' || ev.stage === 'queued') continue;
    if (ev.stage === 'error') {
      lastError = ev.message;
      continue;
    }

    const existing = stageMap.get(ev.stage);
    const status = ev.status as StageStatus;
    if (status === 'running') {
      currentStage = ev.stage;
    } else if (currentStage === ev.stage && (status === 'completed' || status === 'failed')) {
      currentStage = null;
    }

    stageMap.set(ev.stage, {
      name: ev.stage,
      status,
      startedAt: existing?.startedAt ?? (status === 'running' ? ev.createdAt : null),
      finishedAt:
        status === 'completed' || status === 'failed' || status === 'skipped'
          ? ev.createdAt
          : existing?.finishedAt ?? null,
      detail: ev.message ?? existing?.detail ?? null,
    });
  }

  return {
    stages: [...stageMap.values()],
    currentStage,
    lastError,
  };
}

export const analysisRepository = {
  async create(input: {
    userId: string;
    fileId: string;
    filename: string;
    fileType: string;
    fileSizeBytes: number;
  }): Promise<AnalysisSummary> {
    return withTransaction(async (client) => {
      const res = await client.query<AnalysisRow>(
        `INSERT INTO analyses (
          user_id, file_id, original_filename, detected_file_type,
          file_size, status, expires_at
        ) VALUES (
          $1, $2, $3, $4, $5, 'queued',
          now() + make_interval(days => $6)
        )
        RETURNING *`,
        [
          input.userId,
          input.fileId,
          input.filename,
          input.fileType,
          input.fileSizeBytes,
          config.ANALYSIS_RETENTION_DAYS,
        ],
      );
      const row = res.rows[0];

      await client.query(
        `INSERT INTO analysis_events (analysis_id, stage, status, message, payload)
         VALUES ($1, 'queued', 'pending', 'Analysis queued', '{}'::jsonb)`,
        [row.id],
      );

      return mapSummary(row);
    });
  },

  async findByIdForUser(id: string, userId: string): Promise<AnalysisDetail | null> {
    const res = await query<AnalysisRow>(
      `SELECT * FROM analyses WHERE id = $1 AND user_id = $2`,
      [id, userId],
    );
    const row = res.rows[0];
    if (!row) return null;

    const events = await eventsRepository.listAfterForUser(id, userId, 0);
    const { stages, currentStage, lastError } = deriveStagesFromEvents(events);

    return {
      ...mapSummary(row),
      userId: row.user_id,
      fileId: row.file_id ?? '',
      stages,
      currentStage,
      overallSummary: null,
      error: lastError ?? row.error_code,
    };
  },

  async listForUser(
    userId: string,
    q: AnalysisListQuery,
  ): Promise<{ items: AnalysisSummary[]; pagination: PaginationMeta }> {
    const conditions: string[] = ['user_id = $1'];
    const params: unknown[] = [userId];

    if (q.status) {
      const dbStatuses = toDbAnalysisStatusFilter(q.status);
      params.push(dbStatuses);
      conditions.push(`status = ANY($${params.length}::analysis_status[])`);
    }
    if (q.fileType) {
      params.push(q.fileType.toLowerCase());
      conditions.push(`LOWER(detected_file_type) = $${params.length}`);
    }
    if (q.search) {
      params.push(`%${q.search}%`);
      conditions.push(`original_filename ILIKE $${params.length}`);
    }

    const whereClause = `WHERE ${conditions.join(' AND ')}`;
    const countRes = await query<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM analyses ${whereClause}`,
      params,
    );
    const total = Number.parseInt(countRes.rows[0]?.count ?? '0', 10);
    const totalPages = total === 0 ? 0 : Math.ceil(total / q.pageSize);

    const sortCol = SORT_COLUMN_MAP[q.sortBy];
    const sortDir = q.sortDir === 'asc' ? 'ASC' : 'DESC';
    const offset = (q.page - 1) * q.pageSize;

    const listParams = [...params, q.pageSize, offset];
    const rowsRes = await query<AnalysisRow>(
      `SELECT * FROM analyses
       ${whereClause}
       ORDER BY ${sortCol} ${sortDir} NULLS LAST, id DESC
       LIMIT $${listParams.length - 1} OFFSET $${listParams.length}`,
      listParams,
    );

    return {
      items: rowsRes.rows.map(mapSummary),
      pagination: {
        page: q.page,
        pageSize: q.pageSize,
        total,
        totalPages,
      },
    };
  },

  async getResultsForUser(id: string, userId: string): Promise<AnalysisResultsResponse | null> {
    const res = await query<AnalysisRow>(
      `SELECT * FROM analyses WHERE id = $1 AND user_id = $2`,
      [id, userId],
    );
    const row = res.rows[0];
    if (!row) return null;

    const tools = await resultsRepository.findByAnalysisForUser(id, userId);
    const completedCount = tools.filter((t) => t.status === 'completed').length;
    const findingCount = tools.reduce((acc, t) => acc + t.findings.length, 0);
    const overallSummary =
      tools.length > 0
        ? `Format ${row.detected_file_type.toUpperCase()}: ${completedCount} completed analyzer(s), ${findingCount} finding(s) recorded.`
        : null;

    return {
      analysisId: row.id,
      filename: row.original_filename,
      status: fromDbAnalysisStatus(row.status),
      completedAt: row.completed_at ? new Date(row.completed_at).toISOString() : null,
      overallSummary,
      tools,
    };
  },

  async requestCancel(id: string, userId: string): Promise<AnalysisStatus | null> {
    const existing = await query<AnalysisRow>(
      `SELECT * FROM analyses WHERE id = $1 AND user_id = $2`,
      [id, userId],
    );
    const row = existing.rows[0];
    if (!row) return null;

    if (row.status === 'queued' || row.status === 'running') {
      await query(
        `UPDATE analyses
         SET status = 'cancelled', completed_at = COALESCE(completed_at, now()), error_code = 'CANCELLED_BY_USER'
         WHERE id = $1 AND user_id = $2`,
        [id, userId],
      );
      return 'CANCELED';
    }
    return fromDbAnalysisStatus(row.status);
  },

  async findByIdSystem(id: string): Promise<{
    id: string;
    userId: string;
    fileId: string;
    filename: string;
    status: AnalysisStatus;
  } | null> {
    const res = await query<AnalysisRow>(`SELECT * FROM analyses WHERE id = $1`, [id]);
    const row = res.rows[0];
    if (!row) return null;
    return {
      id: row.id,
      userId: row.user_id,
      fileId: row.file_id ?? '',
      filename: row.original_filename,
      status: fromDbAnalysisStatus(row.status),
    };
  },

  async claimNextQueued(): Promise<{
    id: string;
    userId: string;
    fileId: string;
    filename: string;
  } | null> {
    const res = await query<AnalysisRow>(
      `UPDATE analyses
       SET status = 'running', started_at = COALESCE(started_at, now())
       WHERE id = (
         SELECT id FROM analyses
         WHERE status = 'queued'
         ORDER BY created_at ASC
         LIMIT 1
         FOR UPDATE SKIP LOCKED
       )
       RETURNING *`,
    );
    const row = res.rows[0];
    if (!row) return null;
    return {
      id: row.id,
      userId: row.user_id,
      fileId: row.file_id ?? '',
      filename: row.original_filename,
    };
  },

  async markProcessing(id: string): Promise<boolean> {
    const res = await query<AnalysisRow>(
      `UPDATE analyses
       SET status = 'running', started_at = COALESCE(started_at, now())
       WHERE id = $1 AND status = 'queued'
       RETURNING *`,
      [id],
    );
    return res.rows.length > 0;
  },

  async upsertStage(_input: {
    analysisId: string;
    name: string;
    status: StageStatus;
    detail?: string | null;
    seq: number;
  }): Promise<void> {
    // Stage progression is persisted append-only via analysis_events
  },

  async appendEvent(
    analysisId: string,
    eventType: string,
    payload: Record<string, unknown>,
  ): Promise<AnalysisEventRecord> {
    const stage =
      eventType === 'done'
        ? 'done'
        : typeof payload.stage === 'string'
          ? payload.stage
          : typeof payload.error === 'string'
            ? 'error'
            : 'progress';
    const status = typeof payload.status === 'string' ? payload.status : eventType;
    const message =
      typeof payload.detail === 'string'
        ? payload.detail
        : typeof payload.error === 'string'
          ? payload.error
          : null;

    return eventsRepository.append({
      analysisId,
      stage,
      status,
      message,
      payload,
    });
  },

  async getEventsAfter(analysisId: string, afterId: number): Promise<AnalysisEventRecord[]> {
    const all = await eventsRepository.listAllForAnalysis(analysisId);
    return all.filter((e) => e.id > afterId);
  },

  async saveResults(
    analysisId: string,
    _overallSummary: string,
    tools: ToolResultDto[],
  ): Promise<void> {
    await resultsRepository.saveForAnalysis(
      analysisId,
      tools.map((t) => ({
        tool: t.tool,
        category: t.category as 'metadata' | 'hidden_data' | 'integrity' | 'embedded_files',
        status: t.status,
        summary: t.summary,
        findings: t.findings,
        rawOutput: t.rawOutput,
        durationMs: t.durationMs,
        severity: t.severity,
        confidence: t.confidence,
        evidence: t.evidence,
        offsets: t.offsets,
        toolAvailable: t.toolAvailable,
        error: t.error,
      })),
    );
  },

  async markFailed(analysisId: string, errorMessage: string, timedOut = false): Promise<void> {
    await query(
      `UPDATE analyses
       SET status = $2, error_code = $3, completed_at = now()
       WHERE id = $1 AND status <> 'cancelled'`,
      [analysisId, timedOut ? 'timed_out' : 'failed', errorMessage.slice(0, 50)],
    );
  },
};
