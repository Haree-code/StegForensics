import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { KeyRound } from 'lucide-react';
import { filesApi } from '@/api/files.api';
import { env } from '@/config/env';
import { Card, CardHeader, CardBody } from '@/components/ui/Card';
import { Skeleton } from '@/components/ui/Skeleton';
import { formatBytes } from '@/lib/format';
import { useAuth } from '@/context/AuthContext';
import { Badge } from '@/components/ui/Badge';

export function SettingsPage() {
  const { user } = useAuth();
  const limitsQuery = useQuery({
    queryKey: ['upload-limits'],
    queryFn: ({ signal }) => filesApi.uploadLimits(signal),
    staleTime: Infinity,
  });
  const limits = limitsQuery.data;

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <header>
        <h1 className="text-2xl font-semibold text-ink">Settings</h1>
        <p className="mt-1 text-sm text-ink-muted">Workspace information and account shortcuts.</p>
      </header>

      <Card>
        <CardHeader title="Upload limits" subtitle="Provided by the server — these are the values actually enforced." />
        <CardBody>
          {limitsQuery.isLoading || !limits ? (
            <div className="space-y-3" role="status" aria-label="Loading limits">
              <Skeleton className="h-5 w-2/3" />
              <Skeleton className="h-5 w-1/2" />
            </div>
          ) : (
            <dl className="space-y-3 text-sm">
              <div className="flex justify-between gap-4">
                <dt className="text-ink-faint">Maximum file size</dt>
                <dd className="font-mono text-ink">{formatBytes(limits.maxFileSizeBytes)}</dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt className="text-ink-faint">Accepted formats</dt>
                <dd className="text-right font-mono text-ink">{limits.allowedExtensions.join(', ')}</dd>
              </div>
            </dl>
          )}
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="Workspace" />
        <CardBody>
          <dl className="space-y-3 text-sm">
            <div className="flex justify-between gap-4">
              <dt className="text-ink-faint">Signed in as</dt>
              <dd className="text-ink">{user?.email ?? '—'}</dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="text-ink-faint">Role</dt>
              <dd><Badge tone={user?.role === 'ADMIN' ? 'accent' : 'neutral'}>{user?.role ?? '—'}</Badge></dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="text-ink-faint">Default page size</dt>
              <dd className="font-mono text-ink">{env.defaultPageSize} items</dd>
            </div>
          </dl>
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="Security" />
        <CardBody className="flex items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <KeyRound className="mt-0.5 h-4 w-4 text-lilac-300" aria-hidden />
            <p className="text-sm text-ink-muted">Update your password and account details.</p>
          </div>
          <Link to="/profile" className="shrink-0 text-sm font-medium text-lilac-300 hover:text-lilac-200">
            Go to profile
          </Link>
        </CardBody>
      </Card>
    </div>
  );
}
