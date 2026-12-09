import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Radio, CheckCircle2, XCircle, ArrowRight, Loader2, Clock } from 'lucide-react';
import { analysisApi, type AnalysisStage } from '@/api/analysis.api';
import { useSSE } from '@/hooks/useSSE';
import { useToast } from '@/context/ToastContext';
import { Button } from '@/components/ui/Button';
import { Card, CardHeader, CardBody } from '@/components/ui/Card';
import { StatusBadge } from '@/components/ui/Badge';
import { Skeleton } from '@/components/ui/Skeleton';
import { EmptyState } from '@/components/ui/EmptyState';
import { formatDateTime } from '@/lib/format';
import { ApiError } from '@/api/errors';

/** Event payloads the backend may push. Unknown shapes are ignored —
 * the UI only ever shows what the server actually reported. */
interface StageEvent {
  stage?: string;
  status?: string;
  detail?: string;
  error?: string;
}

const TERMINAL_STATUSES = ['COMPLETED', 'FAILED', 'CANCELED', 'CANCELLED'];

export function AnalysisProcessingPage() {
  const { id = '' } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const toast = useToast();
  const queryClient = useQueryClient();

  const detailQuery = useQuery({
    queryKey: ['analysis', id],
    queryFn: ({ signal }) => analysisApi.get(id, signal),
  });

  const detail = detailQuery.data;
  const isTerminal = detail ? TERMINAL_STATUSES.includes(detail.status.toUpperCase()) : false;

  // Live stage list; seeded from the REST fetch, updated by SSE events.
  const [liveStages, setLiveStages] = useState<AnalysisStage[] | null>(null);
  const [cancelRequested, setCancelRequested] = useState(false);
  const navigatedRef = useRef(false);

  const { status: sseStatus, error: sseError } = useSSE({
    path: analysisApi.eventsPath(id),
    enabled: !isTerminal,
    onEvent: (type, data) => {
      if (type === 'done') return;
      const event = (typeof data === 'object' && data !== null ? data : {}) as StageEvent;
      const stageName = event.stage;
      const stageStatus = event.status;
      if (stageName && stageStatus) {
        setLiveStages((prev) => {
          const base = prev ?? detail?.stages ?? [];
          return base.some((s) => s.name === stageName)
            ? base.map((s) =>
                s.name === stageName
                  ? { ...s, status: stageStatus, detail: event.detail ?? s.detail }
                  : s,
              )
            : [...base, { name: stageName, status: stageStatus, detail: event.detail ?? null }];
        });
      }
    },
  });

  // Auto-navigate to results once the backend reports completion.
  useEffect(() => {
    if (detail?.status.toUpperCase() === 'COMPLETED' && !navigatedRef.current) {
      navigatedRef.current = true;
      queryClient.invalidateQueries({ queryKey: ['analysis-results', id] });
      navigate(`/analysis/${encodeURIComponent(id)}/results`, { replace: true });
    }
  }, [detail?.status, id, navigate, queryClient]);

  const cancel = async () => {
    setCancelRequested(true);
    try {
      await analysisApi.cancel(id);
      toast('info', 'Cancellation requested', 'The server is stopping this analysis.');
    } catch (err) {
      setCancelRequested(false);
      toast('error', 'Could not cancel', err instanceof ApiError ? err.message : 'Unexpected error.');
    }
  };

  const stages = liveStages ?? detail?.stages ?? [];

  if (detailQuery.isLoading) {
    return (
      <div className="mx-auto max-w-3xl space-y-6">
        <Skeleton className="h-8 w-2/3" />
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }

  if (detailQuery.isError || !detail) {
    return (
      <div className="mx-auto max-w-3xl">
        <Card>
          <EmptyState
            title="Analysis not found"
            description={(detailQuery.error as Error | undefined)?.message ?? 'It may have been deleted, or the link is wrong.'}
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

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <h1 className="truncate text-2xl font-semibold text-ink">{detail.filename}</h1>
          <p className="mt-1 text-sm text-ink-muted">
            Started {formatDateTime(detail.createdAt)}
          </p>
        </div>
        <StatusBadge status={detail.status} />
      </header>

      <Card>
        <CardHeader
          title="Pipeline stages"
          subtitle="Reported live by the analysis engine — no estimated percentages."
          action={
            <span className="flex items-center gap-2 text-xs text-ink-faint" role="status">
              {sseStatus === 'open' && (
                <>
                  <Radio className="h-3.5 w-3.5 animate-pulse text-success" aria-hidden /> Live
                </>
              )}
              {sseStatus === 'reconnecting' && (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-warning" aria-hidden /> Reconnecting…
                </>
              )}
              {sseStatus === 'connecting' && (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-ink-faint" aria-hidden /> Connecting…
                </>
              )}
            </span>
          }
        />
        <CardBody>
          {sseError && (
            <p role="status" className="mb-4 rounded-lg bg-warning-dim px-4 py-2.5 text-xs text-warning ring-1 ring-warning/30">
              {sseError}
            </p>
          )}

          {stages.length === 0 ? (
            <div className="flex items-center gap-3 py-8 text-sm text-ink-muted" role="status">
              <Loader2 className="h-5 w-5 animate-spin text-lilac-300" aria-hidden />
              Waiting for the server to report the first stage…
            </div>
          ) : (
            <ol className="space-y-1" aria-label="Analysis stages">
              {stages.map((stage) => (
                <StageRow key={stage.name} stage={stage} />
              ))}
            </ol>
          )}

          {detail.error && (
            <div role="alert" className="mt-5 rounded-lg bg-error-dim px-4 py-3 text-sm text-error ring-1 ring-error/30">
              {detail.error}
            </div>
          )}
        </CardBody>
      </Card>

      {!isTerminal && (
        <div className="flex flex-col items-center gap-3 sm:flex-row sm:justify-end">
          <Button variant="ghost" onClick={() => navigate('/history')}>
            View history
          </Button>
          <Button variant="danger" onClick={cancel} loading={cancelRequested}>
            Cancel analysis
          </Button>
        </div>
      )}

      {isTerminal && (
        <div className="flex justify-end">
          <Button
            onClick={() => navigate(`/analysis/${encodeURIComponent(id)}/results`)}
            disabled={detail.status.toUpperCase() !== 'COMPLETED'}
          >
            {detail.status.toUpperCase() === 'COMPLETED' ? (
              <>
                View results <ArrowRight className="h-4 w-4" aria-hidden />
              </>
            ) : (
              'Back to history'
            )}
          </Button>
        </div>
      )}
    </div>
  );
}

function StageRow({ stage }: { stage: AnalysisStage }) {
  const normalized = stage.status.toLowerCase();
  const icon =
    normalized === 'completed' ? (
      <CheckCircle2 className="h-5 w-5 text-success" aria-hidden />
    ) : normalized === 'failed' ? (
      <XCircle className="h-5 w-5 text-error" aria-hidden />
    ) : normalized === 'running' ? (
      <Loader2 className="h-5 w-5 animate-spin text-lilac-300" aria-hidden />
    ) : (
      <Clock className="h-5 w-5 text-ink-faint" aria-hidden />
    );

  return (
    <li className="flex items-start gap-3 rounded-lg px-3 py-2.5 transition-colors hover:bg-forest-800/40">
      <span className="mt-0.5">{icon}</span>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium text-ink">{stage.name}</p>
        {stage.detail && <p className="mt-0.5 text-xs text-ink-muted">{stage.detail}</p>}
      </div>
      <span className="text-2xs uppercase tracking-wide text-ink-faint">{stage.status}</span>
    </li>
  );
}
