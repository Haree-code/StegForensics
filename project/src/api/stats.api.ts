import { client, unwrapData } from '@/api/client';
import { analysisApi, type AnalysisSummary } from '@/api/analysis.api';

export type { AnalysisSummary as AnalysisDetailType };

/** Dashboard stats come entirely from the API; the shape is validated
 * defensively (string or number values) so an unexpected field cannot
 * crash the page. */
export interface DashboardStats {
  totalAnalyses: number;
  pendingAnalyses: number;
  completedAnalyses: number;
  failedAnalyses: number;
  recentAnalyses: AnalysisSummary[];
}

export const statsApi = {
  dashboard: async (signal?: AbortSignal) => {
    try {
      const data = await unwrapData<Record<string, unknown>>(client.get('/dashboard/stats', { signal }));
      const numOf = (key: string): number => {
        const value = data[key];
        return typeof value === 'number' ? value : typeof value === 'string' ? Number(value) || 0 : 0;
      };
      const recent = Array.isArray(data.recentAnalyses) ? data.recentAnalyses : [];
      return {
        totalAnalyses: numOf('totalAnalyses'),
        pendingAnalyses: numOf('pendingAnalyses'),
        completedAnalyses: numOf('completedAnalyses'),
        failedAnalyses: numOf('failedAnalyses'),
        recentAnalyses: recent as AnalysisSummary[],
      } satisfies DashboardStats;
    } catch (err) {
      // No dedicated stats endpoint: derive the same numbers from history.
      if (err instanceof Error && 'status' in err && (err as { status: number }).status === 404) {
        return deriveFromHistory(signal);
      }
      throw err;
    }
  },
};

async function deriveFromHistory(signal?: AbortSignal): Promise<DashboardStats> {
  const envelope = await analysisApi.history({ page: 1, pageSize: 100 }, signal);
  const items = envelope.data?.items ?? [];
  return {
    totalAnalyses: envelope.data?.pagination?.total ?? items.length,
    pendingAnalyses: items.filter((i) => ['PENDING', 'QUEUED', 'PROCESSING'].includes(i.status)).length,
    completedAnalyses: items.filter((i) => i.status === 'COMPLETED').length,
    failedAnalyses: items.filter((i) => i.status === 'FAILED').length,
    recentAnalyses: items.slice(0, 5),
  };
}
