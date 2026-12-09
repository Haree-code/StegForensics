import { client, downloadBlob } from '@/api/client';

export const reportsApi = {
  exportAnalysis: (analysisId: string, format: 'pdf' | 'json' = 'pdf'): Promise<void> =>
    downloadBlob(
      client.get(`/reports/analysis/${encodeURIComponent(analysisId)}`, {
        params: { format },
        responseType: 'blob',
      }),
      `analysis-${analysisId}-report.${format}`,
    ),
};
