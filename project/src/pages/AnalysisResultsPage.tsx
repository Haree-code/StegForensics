import { useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Download, FileDown, FileJson, Loader2 } from 'lucide-react';
import { resultsApi, type ToolResult } from '@/api/results.api';
import { reportsApi } from '@/api/reports.api';
import { useToast } from '@/context/ToastContext';
import { Card, CardHeader, CardBody } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Skeleton } from '@/components/ui/Skeleton';
import { EmptyState } from '@/components/ui/EmptyState';
import { StatusBadge } from '@/components/ui/Badge';
import { ToolResultCard } from '@/components/feature/analysis/ToolResultCard';
import { formatDateTime } from '@/lib/format';
import { ApiError } from '@/api/errors';

const CATEGORY_LABELS: Record<string, string> = {
  metadata: 'Metadata forensics',
  hidden_data: 'Hidden data detection',
  integrity: 'Integrity verification',
  embedded_files: 'Embedded files',
};

const CATEGORY_ORDER = ['metadata', 'hidden_data', 'integrity', 'embedded_files'] as const;

export function AnalysisResultsPage() {
  const { id = '' } = useParams<{ id: string }>();
  const toast = useToast();
  const [exporting, setExporting] = useState<'pdf' | 'json' | null>(null);

  const query = useQuery({
    queryKey: ['analysis-results', id],
    queryFn: ({ signal }) => resultsApi.get(id, signal),
    // Completed analyses don't change; keep results stable.
    staleTime: 5 * 60 * 1000,
  });

  const grouped = useMemo(() => {
    const tools = query.data?.tools ?? [];
    const groups = new Map<string, ToolResult[]>();
    for (const tool of tools) {
      const key = tool.category in CATEGORY_LABELS ? tool.category : 'other';
      const list = groups.get(key) ?? [];
      list.push(tool);
      groups.set(key, list);
    }
    return [...groups.entries()].sort(
      ([a], [b]) =>
        (CATEGORY_ORDER.indexOf(a as typeof CATEGORY_ORDER[number]) + 1 || CATEGORY_ORDER.length + 1) -
        (CATEGORY_ORDER.indexOf(b as typeof CATEGORY_ORDER[number]) + 1 || CATEGORY_ORDER.length + 1),
    );
  }, [query.data]);

  const exportReport = async (format: 'pdf' | 'json') => {
    setExporting(format);
    try {
      await reportsApi.exportAnalysis(id, format);
      toast('success', 'Report downloaded', `The ${format.toUpperCase()} report has been saved.`);
    } catch (err) {
      toast('error', 'Export failed', err instanceof ApiError ? err.message : 'Unexpected error.');
    } finally {
      setExporting(null);
    }
  };

  if (query.isLoading) {
    return (
      <div className="mx-auto max-w-4xl space-y-6">
        <Skeleton className="h-8 w-2/3" />
        <Skeleton className="h-24 w-full" />
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }

  if (query.isError || !query.data) {
    return (
      <div className="mx-auto max-w-4xl">
        <Card>
          <EmptyState
            title="Results unavailable"
            description={(query.error as Error | undefined)?.message ?? 'The results for this analysis could not be loaded.'}
            action={
              <Link to="/history" className="rounded-lg bg-lilac-300 px-4 py-2 text-sm font-medium text-forest-950 hover:bg-lilac-200">
                Back to history
              </Link>
            }
          />
        </Card>
      </div>
    );
  }

  const { filename, status, completedAt, overallSummary, tools } = query.data;

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <header className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <h1 className="truncate text-2xl font-semibold text-ink">{filename}</h1>
          <p className="mt-1 text-sm text-ink-muted">Finished {formatDateTime(completedAt)}</p>
        </div>
        <div className="flex items-center gap-2">
          <StatusBadge status={status} />
        </div>
      </header>

      {overallSummary && (
        <Card>
          <CardBody>
            <h2 className="text-sm font-semibold text-ink">Overall findings</h2>
            <p className="mt-2 text-sm leading-relaxed text-ink-muted">{overallSummary}</p>
          </CardBody>
        </Card>
      )}

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-end">
        {exporting && (
          <span className="flex items-center gap-2 text-xs text-ink-muted" role="status" aria-live="polite">
            <Loader2 className="h-3.5 w-3.5 animate-spin text-lilac-300" aria-hidden />
            Generating {exporting.toUpperCase()} report…
          </span>
        )}
        <Button
          variant="secondary"
          onClick={() => exportReport('json')}
          loading={exporting === 'json'}
          disabled={exporting !== null}
        >
          {exporting === 'json' ? null : <FileJson className="h-4 w-4" aria-hidden />} Export JSON
        </Button>
        <Button
          onClick={() => exportReport('pdf')}
          loading={exporting === 'pdf'}
          disabled={exporting !== null}
        >
          {exporting === 'pdf' ? null : <FileDown className="h-4 w-4" aria-hidden />} Export PDF report
        </Button>
      </div>

      {tools.length === 0 ? (
        <Card>
          <EmptyState title="No tool results" description="The server did not return any tool output for this analysis." />
        </Card>
      ) : (
        grouped.map(([category, categoryTools]) => (
          <Card key={category}>
            <CardHeader title={CATEGORY_LABELS[category] ?? category} subtitle={`${categoryTools.length} tool${categoryTools.length === 1 ? '' : 's'}`} />
            <CardBody className="space-y-3">
              {categoryTools.map((tool) => (
                <ToolResultCard key={`${category}-${tool.tool}`} tool={tool} />
              ))}
            </CardBody>
          </Card>
        ))
      )}

      <p className="flex items-center gap-2 text-xs text-ink-faint">
        <Download className="h-3.5 w-3.5" aria-hidden />
        Reports are generated server-side and may take a few seconds for large images.
      </p>
      {exporting && <Loader2 className="sr-only" aria-hidden />}
    </div>
  );
}
