import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { Search } from 'lucide-react';
import { analysisApi } from '@/api/analysis.api';
import { env } from '@/config/env';
import { useUrlQueryState } from '@/hooks/useUrlQueryState';
import { Card, CardHeader } from '@/components/ui/Card';
import { DataTable, type Column } from '@/components/ui/DataTable';
import { StatusBadge } from '@/components/ui/Badge';
import { PaginationControls } from '@/components/ui/Pagination';
import { TableSkeleton } from '@/components/ui/Skeleton';
import { EmptyState } from '@/components/ui/EmptyState';
import { formatRelative, formatBytes } from '@/lib/format';
import type { AnalysisSummary } from '@/api/analysis.api';
import type { SortDir } from '@/types/api';

const STATUS_OPTIONS = ['PENDING', 'QUEUED', 'PROCESSING', 'COMPLETED', 'FAILED', 'CANCELED'] as const;

export function HistoryPage() {
  const navigate = useNavigate();
  const { values, setValues } = useUrlQueryState({
    page: '1',
    pageSize: String(env.defaultPageSize),
    status: '',
    search: '',
    sortBy: 'createdAt',
    sortDir: 'desc',
  });

  const page = Number(values.page) || 1;
  const pageSize = Math.min(Number(values.pageSize) || env.defaultPageSize, env.maxPageSize);

  const query = useQuery({
    queryKey: ['history', values],
    queryFn: ({ signal }) =>
      analysisApi.history(
        {
          page,
          pageSize,
          search: values.search || undefined,
          status: values.status || undefined,
          sortBy: values.sortBy,
          sortDir: (values.sortDir as SortDir) || 'desc',
        },
        signal,
      ),
  });

  const columns = useMemo<Column<AnalysisSummary>[]>(
    () => [
      {
        key: 'filename',
        header: 'File',
        sortable: true,
        render: (row) => (
          <div className="min-w-0">
            <p className="truncate font-medium text-ink">{row.filename}</p>
            {typeof row.fileSizeBytes === 'number' && (
              <p className="mt-0.5 text-xs text-ink-faint">{formatBytes(row.fileSizeBytes)}</p>
            )}
          </div>
        ),
      },
      {
        key: 'status',
        header: 'Status',
        sortable: true,
        render: (row) => <StatusBadge status={row.status} />,
      },
      {
        key: 'createdAt',
        header: 'Started',
        sortable: true,
        render: (row) => <span className="text-ink-muted">{formatRelative(row.createdAt)}</span>,
      },
      {
        key: 'completedAt',
        header: 'Completed',
        render: (row) => <span className="text-ink-muted">{formatRelative(row.completedAt)}</span>,
      },
    ],
    [],
  );

  const handleSort = (key: string) => {
    const newDir = values.sortBy === key && values.sortDir === 'asc' ? 'desc' : 'asc';
    setValues({ sortBy: key, sortDir: newDir }, { resetPageKeys: ['sortBy'] });
  };

  const items = query.data?.data?.items ?? [];
  const pagination = query.data?.data?.pagination ?? null;

  return (
    <div className="space-y-6">
      <header className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold text-ink">Analysis history</h1>
          <p className="mt-1 text-sm text-ink-muted">Every analysis you have run, newest first.</p>
        </div>
        <div className="relative sm:w-72">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-faint" aria-hidden />
          <input
            type="search"
            aria-label="Search analyses by filename"
            placeholder="Search filename…"
            defaultValue={values.search}
            onChange={(e) => setValues({ search: e.target.value }, { resetPageKeys: ['search'] })}
            className="w-full rounded-lg border border-forest-700 bg-forest-900 py-2 pl-9 pr-3 text-sm text-ink placeholder:text-ink-faint focus:border-lilac-300 focus:outline-none focus:ring-2 focus:ring-lilac-300/40"
          />
        </div>
      </header>

      <Card>
        <CardHeader
          title="All analyses"
          action={
            <label className="flex items-center gap-2 text-sm text-ink-muted">
              Status
              <select
                value={values.status}
                onChange={(e) => setValues({ status: e.target.value }, { resetPageKeys: ['status'] })}
                aria-label="Filter by status"
                className="rounded-md border border-forest-700 bg-forest-900 px-2.5 py-1.5 text-sm text-ink focus:border-lilac-300 focus:outline-none focus:ring-2 focus:ring-lilac-300/40"
              >
                <option value="">All</option>
                {STATUS_OPTIONS.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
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
              onSort={handleSort}
              onRowClick={(row) => navigate(`/analysis/${encodeURIComponent(row.id)}`)}
              loading={query.isLoading}
              skeleton={<TableSkeleton rows={pageSize > 8 ? 8 : pageSize} cols={4} />}
              emptyState={
                values.search || values.status ? (
                  <EmptyState title="No matches" description="Try a different search term or clear the status filter." />
                ) : (
                  <EmptyState title="No analyses yet" description="Upload an image to run your first analysis." />
                )
              }
            />
            <PaginationControls pagination={pagination} onPageChange={(p) => setValues({ page: p })} />
          </>
        )}
      </Card>
    </div>
  );
}
