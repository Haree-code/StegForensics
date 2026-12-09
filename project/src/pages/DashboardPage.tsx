import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { FileSearch, Clock, CheckCircle2, XCircle } from 'lucide-react';
import { statsApi } from '@/api/stats.api';
import { Card, CardHeader, CardBody } from '@/components/ui/Card';
import { Skeleton } from '@/components/ui/Skeleton';
import { StatusBadge } from '@/components/ui/Badge';
import { EmptyState } from '@/components/ui/EmptyState';
import { formatRelative, formatBytes } from '@/lib/format';

export function DashboardPage() {
  const { data, isLoading, isError, error } = useQuery({
    queryKey: ['dashboard-stats'],
    queryFn: ({ signal }) => statsApi.dashboard(signal),
  });

  if (isError) {
    return (
      <Card>
        <CardBody>
          <div role="alert" className="rounded-lg bg-error-dim px-4 py-3 text-sm text-error ring-1 ring-error/30">
            {(error as Error).message ?? 'Could not load your dashboard.'}
          </div>
        </CardBody>
      </Card>
    );
  }

  return (
    <div className="space-y-8">
      <header>
        <h1 className="text-2xl font-semibold text-ink">Dashboard</h1>
        <p className="mt-1 text-sm text-ink-muted">Overview of your image analyses.</p>
      </header>

      <section aria-label="Statistics" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          icon={<FileSearch className="h-5 w-5 text-lilac-300" aria-hidden />}
          label="Total analyses"
          value={data?.totalAnalyses}
          loading={isLoading}
        />
        <StatCard
          icon={<Clock className="h-5 w-5 text-butter-200" aria-hidden />}
          label="In progress"
          value={data?.pendingAnalyses}
          loading={isLoading}
        />
        <StatCard
          icon={<CheckCircle2 className="h-5 w-5 text-success" aria-hidden />}
          label="Completed"
          value={data?.completedAnalyses}
          loading={isLoading}
        />
        <StatCard
          icon={<XCircle className="h-5 w-5 text-error" aria-hidden />}
          label="Failed"
          value={data?.failedAnalyses}
          loading={isLoading}
        />
      </section>

      <Card>
        <CardHeader
          title="Recent analyses"
          action={
            <Link to="/history" className="text-sm font-medium text-lilac-300 transition-colors hover:text-lilac-200">
              View all
            </Link>
          }
        />
        {isLoading ? (
          <div className="space-y-3 px-6 py-5" role="status" aria-label="Loading recent analyses">
            {Array.from({ length: 4 }).map((_, i) => (
              <Skeleton key={i} className="h-10 w-full" />
            ))}
          </div>
        ) : (data?.recentAnalyses?.length ?? 0) === 0 ? (
          <EmptyState
            title="No analyses yet"
            description="Upload an image to run your first forensic analysis."
            action={
              <Link
                to="/upload"
                className="rounded-lg bg-lilac-300 px-4 py-2 text-sm font-medium text-forest-950 transition-colors hover:bg-lilac-200"
              >
                Start an analysis
              </Link>
            }
          />
        ) : (
          <ul>
            {data!.recentAnalyses.map((item) => (
              <li key={item.id} className="border-b border-forest-800/60 last:border-0">
                <Link
                  to={`/analysis/${encodeURIComponent(item.id)}`}
                  className="flex items-center justify-between gap-4 px-6 py-4 transition-colors hover:bg-forest-800/40"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-ink">{item.filename}</p>
                    <p className="mt-0.5 text-xs text-ink-faint">
                      {formatRelative(item.createdAt)}
                      {typeof item.fileSizeBytes === 'number' ? ` — ${formatBytes(item.fileSizeBytes)}` : ''}
                    </p>
                  </div>
                  <StatusBadge status={item.status} />
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}

function StatCard({
  icon,
  label,
  value,
  loading,
}: {
  icon: React.ReactNode;
  label: string;
  value: number | undefined;
  loading: boolean;
}) {
  return (
    <div className="rounded-xl bg-forest-900 p-5 ring-1 ring-forest-700/60">
      <div className="flex items-center gap-2 text-ink-muted">
        {icon}
        <p className="text-sm font-medium">{label}</p>
      </div>
      {loading || value === undefined ? (
        <Skeleton className="mt-2 h-8 w-16" />
      ) : (
        <p className="mt-2 text-3xl font-semibold text-ink" aria-live="polite">
          {value}
        </p>
      )}
    </div>
  );
}
