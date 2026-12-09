import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Search } from 'lucide-react';
import { adminApi, type AdminUser } from '@/api/admin.api';
import { env } from '@/config/env';
import { useUrlQueryState } from '@/hooks/useUrlQueryState';
import { useToast } from '@/context/ToastContext';
import { Card, CardHeader } from '@/components/ui/Card';
import { DataTable, type Column } from '@/components/ui/DataTable';
import { Badge } from '@/components/ui/Badge';
import { PaginationControls } from '@/components/ui/Pagination';
import { TableSkeleton } from '@/components/ui/Skeleton';
import { EmptyState } from '@/components/ui/EmptyState';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { formatRelative } from '@/lib/format';
import { ApiError } from '@/api/errors';
import type { SortDir } from '@/types/api';

const ROLE_OPTIONS = ['USER', 'ADMIN'] as const;

export function AdminUsersPage() {
  const toast = useToast();
  const queryClient = useQueryClient();
  const { values, setValues } = useUrlQueryState({
    page: '1',
    pageSize: String(env.defaultPageSize),
    search: '',
    role: '',
    sortBy: 'createdAt',
    sortDir: 'desc',
  });

  const [confirmChange, setConfirmChange] = useState<{ user: AdminUser; role: string } | null>(null);

  const page = Number(values.page) || 1;
  const pageSize = Math.min(Number(values.pageSize) || env.defaultPageSize, env.maxPageSize);

  const query = useQuery({
    queryKey: ['admin-users', values],
    queryFn: ({ signal }) =>
      adminApi.users(
        {
          page,
          pageSize,
          search: values.search || undefined,
          role: values.role || undefined,
          sortBy: values.sortBy,
          sortDir: (values.sortDir as SortDir) || 'desc',
        },
        signal,
      ),
  });

  const applyRole = async () => {
    if (!confirmChange) return;
    try {
      await adminApi.setUserRole(confirmChange.user.id, confirmChange.role);
      toast('success', 'Role updated', `${confirmChange.user.name} is now ${confirmChange.role}.`);
      queryClient.invalidateQueries({ queryKey: ['admin-users'] });
    } catch (err) {
      toast('error', 'Could not update role', err instanceof ApiError ? err.message : 'Unexpected error.');
    } finally {
      setConfirmChange(null);
    }
  };

  const columns: Column<AdminUser>[] = [
    {
      key: 'name',
      header: 'User',
      sortable: true,
      render: (row) => (
        <div className="min-w-0">
          <p className="truncate font-medium text-ink">{row.name}</p>
          <p className="mt-0.5 truncate text-xs text-ink-faint">{row.email}</p>
        </div>
      ),
    },
    {
      key: 'role',
      header: 'Role',
      sortable: true,
      render: (row) => (
        <select
          value={row.role}
          aria-label={`Role for ${row.name}`}
          onClick={(e) => e.stopPropagation()}
          onChange={(e) => setConfirmChange({ user: row, role: e.target.value })}
          className="rounded-md border border-forest-700 bg-forest-900 px-2 py-1 text-xs text-ink focus:border-lilac-300 focus:outline-none focus:ring-2 focus:ring-lilac-300/40"
        >
          {ROLE_OPTIONS.map((r) => (
            <option key={r} value={r}>{r}</option>
          ))}
        </select>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      render: (row) => <Badge tone={row.status.toUpperCase() === 'ACTIVE' ? 'success' : 'warning'}>{row.status}</Badge>,
    },
    {
      key: 'createdAt',
      header: 'Joined',
      sortable: true,
      render: (row) => <span className="text-ink-muted">{formatRelative(row.createdAt)}</span>,
    },
  ];

  const items = query.data?.data?.items ?? [];
  const pagination = query.data?.data?.pagination ?? null;

  return (
    <div className="space-y-6">
      <header className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold text-ink">Users</h1>
          <p className="mt-1 text-sm text-ink-muted">Manage accounts and permissions.</p>
        </div>
        <div className="relative sm:w-72">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-faint" aria-hidden />
          <input
            type="search"
            aria-label="Search users by name or email"
            placeholder="Search users…"
            defaultValue={values.search}
            onChange={(e) => setValues({ search: e.target.value }, { resetPageKeys: ['search'] })}
            className="w-full rounded-lg border border-forest-700 bg-forest-900 py-2 pl-9 pr-3 text-sm text-ink placeholder:text-ink-faint focus:border-lilac-300 focus:outline-none focus:ring-2 focus:ring-lilac-300/40"
          />
        </div>
      </header>

      <Card>
        <CardHeader
          title="Accounts"
          action={
            <label className="flex items-center gap-2 text-sm text-ink-muted">
              Role
              <select
                value={values.role}
                onChange={(e) => setValues({ role: e.target.value }, { resetPageKeys: ['role'] })}
                aria-label="Filter by role"
                className="rounded-md border border-forest-700 bg-forest-900 px-2.5 py-1.5 text-sm text-ink focus:border-lilac-300 focus:outline-none focus:ring-2 focus:ring-lilac-300/40"
              >
                <option value="">All</option>
                {ROLE_OPTIONS.map((r) => (
                  <option key={r} value={r}>{r}</option>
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
              skeleton={<TableSkeleton rows={8} cols={4} />}
              emptyState={<EmptyState title="No users found" description="Adjust the search or role filter." />}
            />
            <PaginationControls pagination={pagination} onPageChange={(p) => setValues({ page: p })} />
          </>
        )}
      </Card>

      <Modal open={confirmChange !== null} onClose={() => setConfirmChange(null)} title="Confirm role change">
        <p className="text-sm text-ink-muted">
          Change <span className="font-medium text-ink">{confirmChange?.user.name}</span> from{' '}
          <span className="font-mono text-ink">{confirmChange?.user.role}</span> to{' '}
          <span className="font-mono text-lilac-300">{confirmChange?.role}</span>? This takes effect on their next
          request.
        </p>
        <div className="mt-6 flex justify-end gap-3">
          <Button variant="ghost" onClick={() => setConfirmChange(null)}>Cancel</Button>
          <Button onClick={applyRole}>Confirm change</Button>
        </div>
      </Modal>
    </div>
  );
}
