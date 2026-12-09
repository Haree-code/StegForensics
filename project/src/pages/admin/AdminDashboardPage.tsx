import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { adminApi } from '@/api/admin.api';
import { Card, CardHeader } from '@/components/ui/Card';
import { Skeleton } from '@/components/ui/Skeleton';
import { EmptyState } from '@/components/ui/EmptyState';
import { StatusBadge } from '@/components/ui/Badge';
import { formatRelative } from '@/lib/format';
import type { AdminUser } from '@/api/admin.api';
import type { AnalysisSummary } from '@/api/analysis.api';

export function AdminDashboardPage() {
  const statsQuery = useQuery({
    queryKey: ['admin-dashboard'],
    queryFn: ({ signal }) => adminApi.dashboard(signal),
  });

  const recentUsersQuery = useQuery({
    queryKey: ['admin-users', { recent: true }],
    queryFn: ({ signal }) => adminApi.users({ page: 1, pageSize: 5, sortBy: 'createdAt', sortDir: 'desc' }, signal),
  });

  const recentAnalysesQuery = useQuery({
    queryKey: ['admin-analyses', { recent: true }],
    queryFn: ({ signal }) => adminApi.analyses({ page: 1, pageSize: 5, sortBy: 'createdAt', sortDir: 'desc' }, signal),
  });

  const stats = statsQuery.data?.data ?? {};
  const statEntries = Object.entries(stats).filter(([, value]) => typeof value === 'number' || typeof value === 'string');

  return (
    <div className="space-y-8">
      <header>
        <h1 className="text-2xl font-semibold text-ink">Admin dashboard</h1>
        <p className="mt-1 text-sm text-ink-muted">Platform-wide overview, straight from the API.</p>
      </header>

      <section aria-label="Platform statistics" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {statsQuery.isLoading ? (
          Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-24 w-full rounded-xl" />)
        ) : statsQuery.isError ? (
          <div role="alert" className="sm:col-span-2 xl:col-span-4">
            <div className="rounded-lg bg-error-dim px-4 py-3 text-sm text-error ring-1 ring-error/30">
              {(statsQuery.error as Error).message}
            </div>
          </div>
        ) : statEntries.length === 0 ? (
          <p className="text-sm text-ink-muted sm:col-span-2 xl:col-span-4">No statistics reported by the server.</p>
        ) : (
          statEntries.map(([key, value]) => (
            <div key={key} className="rounded-xl bg-forest-900 p-5 ring-1 ring-forest-700/60">
              <p className="text-sm font-medium capitalize text-ink-muted">{key.replace(/([A-Z])/g, ' $1').trim()}</p>
              <p className="mt-2 text-3xl font-semibold text-ink">{String(value)}</p>
            </div>
          ))
        )}
      </section>

      <div className="grid gap-6 xl:grid-cols-2">
        <Card>
          <CardHeader
            title="Newest users"
            action={
              <Link to="/admin/users" className="text-sm font-medium text-lilac-300 hover:text-lilac-200">
                Manage
              </Link>
            }
          />
          {recentUsersQuery.isLoading ? (
            <div className="space-y-3 px-6 py-5" role="status" aria-label="Loading users">
              {Array.from({ length: 4 }).map((_, i) => (
                <Skeleton key={i} className="h-10 w-full" />
              ))}
            </div>
          ) : (recentUsersQuery.data?.data?.items?.length ?? 0) === 0 ? (
            <EmptyState title="No users yet" />
          ) : (
            <ul>
              {recentUsersQuery.data!.data!.items.map((user: AdminUser) => (
                <li key={user.id} className="flex items-center justify-between gap-4 border-b border-forest-800/60 px-6 py-3.5 last:border-0">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-ink">{user.name}</p>
                    <p className="truncate text-xs text-ink-faint">{user.email}</p>
                  </div>
                  <span className="shrink-0 text-xs text-ink-muted">{formatRelative(user.createdAt)}</span>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card>
          <CardHeader
            title="Latest analyses"
            action={
              <Link to="/admin/analyses" className="text-sm font-medium text-lilac-300 hover:text-lilac-200">
                View all
              </Link>
            }
          />
          {recentAnalysesQuery.isLoading ? (
            <div className="space-y-3 px-6 py-5" role="status" aria-label="Loading analyses">
              {Array.from({ length: 4 }).map((_, i) => (
                <Skeleton key={i} className="h-10 w-full" />
              ))}
            </div>
          ) : (recentAnalysesQuery.data?.data?.items?.length ?? 0) === 0 ? (
            <EmptyState title="No analyses yet" />
          ) : (
            <ul>
              {recentAnalysesQuery.data!.data!.items.map((item: AnalysisSummary) => (
                <li key={item.id} className="border-b border-forest-800/60 last:border-0">
                  <Link
                    to={`/analysis/${encodeURIComponent(item.id)}`}
                    className="flex items-center justify-between gap-4 px-6 py-3.5 transition-colors hover:bg-forest-800/40"
                  >
                    <span className="truncate text-sm font-medium text-ink">{item.filename}</span>
                    <StatusBadge status={item.status} />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </div>
  );
}
