import { query } from '../db/pool.js';

export interface AnalysisEventRecord {
  id: number;
  analysisId: string;
  eventType: string;
  stage: string;
  status: string;
  message: string | null;
  payload: Record<string, unknown>;
  createdAt: string;
}

interface EventRow {
  id: string | number;
  analysis_id: string;
  stage: string;
  status: string;
  message: string | null;
  payload: Record<string, unknown>;
  created_at: Date | string;
}

function mapEvent(row: EventRow): AnalysisEventRecord {
  return {
    id: Number(row.id),
    analysisId: row.analysis_id,
    eventType: row.stage === 'done' ? 'done' : 'message',
    stage: row.stage,
    status: row.status,
    message: row.message,
    payload: row.payload ?? {},
    createdAt: new Date(row.created_at).toISOString(),
  };
}

export const eventsRepository = {
  async append(input: {
    analysisId: string;
    stage: string;
    status: string;
    message?: string | null;
    payload?: Record<string, unknown>;
  }): Promise<AnalysisEventRecord> {
    const res = await query<EventRow>(
      `INSERT INTO analysis_events (analysis_id, stage, status, message, payload)
       VALUES ($1, $2, $3, $4, $5::jsonb)
       RETURNING *`,
      [
        input.analysisId,
        input.stage,
        input.status,
        input.message ?? null,
        JSON.stringify(input.payload ?? {}),
      ],
    );
    return mapEvent(res.rows[0]);
  },

  async listAfterForUser(
    analysisId: string,
    userId: string,
    afterId: number,
  ): Promise<AnalysisEventRecord[]> {
    const res = await query<EventRow>(
      `SELECT e.*
       FROM analysis_events e
       INNER JOIN analyses a ON a.id = e.analysis_id
       WHERE e.analysis_id = $1 AND a.user_id = $2 AND e.id > $3
       ORDER BY e.id ASC`,
      [analysisId, userId, afterId],
    );
    return res.rows.map(mapEvent);
  },

  async listAllForAnalysis(analysisId: string): Promise<AnalysisEventRecord[]> {
    const res = await query<EventRow>(
      `SELECT * FROM analysis_events
       WHERE analysis_id = $1
       ORDER BY id ASC`,
      [analysisId],
    );
    return res.rows.map(mapEvent);
  },
};
