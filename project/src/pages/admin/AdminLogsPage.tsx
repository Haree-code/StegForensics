import { useQuery } from '@tanstack/react-query';
import { Search } from 'lucide-react';
import { adminApi } from '@/api/admin.api';
import { env } from '@/config/env';
import { useUrlQueryState } from '@/hooks/useUrlQueryState';
import { Card, CardHeader } from '@/components/ui/Card';
import { DataTable, type Column } from '@/components/ui/DataTable';
import { Badge, type BadgeTone } from '@/components/ui/Badge';
import { PaginationControls } from '@/components/ui/Pagination';
import { TableSkeleton } from '@/components/ui/Skeleton';
import { EmptyState } from '@/components/ui/EmptyState';
import { formatDateTime } from '@/lib/format';
import type { AdminLogEntry } from '@/api/admin.api';
import type { SortDir } from '@/types/api';

const LEVEL_OPTIONS = ['DEBUG', 'INFO', 'WARN', 'ERROR'] as const;

const LEVEL_TONES: Record<string, BadgeTone> = {
  DEBUG: 'neutral',
  INFO: 'info',
  WARN: 'warning',
  ERROR: 'error',
};

export function AdminLogsPage() {
  const { values, setValues } = useUrlQueryState({
    page: '1',
    pageSize: String(env.defaultPageSize),
    search: '',
    level: '',
    sortBy: 'timestamp',
    sortDir: 'desc',
  });

  const page = Number(values.page) || 1;
  const pageSize = Math.min(Number(values.pageSize) || env.defaultPageSize, env.maxPageSize);

  const query = useQuery({
    queryKey: ['admin-logs', values],
    queryFn: ({ signal }) =>
      adminApi.logs(
        {
          page,
          pageSize,
          search: values.search || undefined,
          level: values.level || undefined,
          sortBy: values.sortBy,
          sortDir: (values.sortDir as SortDir) || 'desc',
        },
        signal,
      ),
    refetchInterval: 30_000,
  });

  const columns: Column<AdminLogEntry>[] = [
    {
      key: 'timestamp',
      header: 'Time',
      sortable: true,
      render: (row) => (
        <time dateTime={row.timestamp} className="font-mono text-xs text-ink-muted">
          {formatDateTime(row.timestamp)}
        </time>
      ),
    },
    {
      key: 'level',
      header: 'Level',
      sortable: true,
      render: (row) => <Badge tone={LEVEL_TONES[row.level.toUpperCase()] ?? 'neutral'}>{row.level}</Badge>,
    },
    {
      key: 'action',
      header: 'Action',
      render: (row) => <span className="font-mono text-sm text-ink">{row.action}</span>,
    },
    {
      key: 'actor',
      header: 'Actor',
      render: (row) => <span className="text-ink-muted">{row.actor ?? 'system'}</span>,
    },
    {
      key: 'detail',
      header: 'Detail',
      render: (row) => <span className="block max-w-sm truncate text-ink-muted">{row.detail ?? '—'}</span>,
    },
  ];

  const items = query.data?.data?.items ?? [];
  const pagination = query.data?.data?.pagination ?? null;

  return (
    <div className="space-y-6">
      <header className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold text-ink">Logs</h1>
          <p className="mt-1 text-sm text-ink-muted">Audit trail of platform events, refreshed periodically.</p>
        </div>
        <div className="relative sm:w-72">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-faint" aria-hidden />
          <input
            type="search"
            aria-label="Search logs by action or actor"
            placeholder="Search logs…"
            defaultValue={values.search}
            onChange={(e) => setValues({ search: e.target.value }, { resetPageKeys: ['search'] })}
            className="w-full rounded-lg border border-forest-700 bg-forest-900 py-2 pl-9 pr-3 text-sm text-ink placeholder:text-ink-faint focus:border-lilac-300 focus:outline-none focus:ring-2 focus:ring-lilac-300/40"
          />
        </div>
      </header>

      <Card>
        <CardHeader
          title="Events"
          action={
            <label className="flex items-center gap-2 text-sm text-ink-muted">
              Level
              <select
                value={values.level}
                onChange={(e) => setValues({ level: e.target.value }, { resetPageKeys: ['level'] })}
                aria-label="Filter by level"
                className="rounded-md border border-forest-700 bg-forest-900 px-2.5 py-1.5 text-sm text-ink focus:border-lilac-300 focus:outline-none focus:ring-2 focus:ring-lilac-300/40"
              >
                <option value="">All</option>
                {LEVEL_OPTIONS.map((l) => (
                  <option key={l} value={l}>{l}</option>
                ))}
              </select>
            </label>
          }
        />
        {query.isError ? (
          <div role="alert" className="px-6 py-5">
            <div className="rounded-lg bg-error-dim px-4 py-3 text-sm text-error ring-1 ring-error/30">
              {(query.error as Error).message}
            </div>
          </div>
        ) : (
          <>
            <DataTable
              columns={columns}
              rows={items}
              rowKey={(row) => row.id}
              sortBy={values.sortBy}
              sortDir={(values.sortDir as SortDir) || 'desc'}
              onSort={(key) => {
                const newDir = values.sortBy === key && values.sortDir === 'asc' ? 'desc' : 'asc';
                setValues({ sortBy: key, sortDir: newDir }, { resetPageKeys: ['sortBy'] });
              }}
              loading={query.isLoading}
              skeleton={<TableSkeleton rows={10} cols={5} />}
              emptyState={<EmptyState title="No log entries" description="Events will appear here as the platform is used." />}
            />
            <PaginationControls pagination={pagination} onPageChange={(p) => setValues({ page: p })} />
          </>
        )}
      </Card>
    </div>
  );
}
