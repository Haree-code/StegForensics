import { Link } from 'react-router-dom';
import { ShieldOff, FileQuestion } from 'lucide-react';

export function ForbiddenPage() {
  return (
    <ErrorShell
      icon={<ShieldOff className="h-7 w-7 text-error" aria-hidden />}
      code="403"
      title="Access denied"
      description="Your account does not have permission to view this area. If you believe this is a mistake, contact an administrator."
    />
  );
}

export function NotFoundPage() {
  return (
    <ErrorShell
      icon={<FileQuestion className="h-7 w-7 text-lilac-300" aria-hidden />}
      code="404"
      title="Page not found"
      description="The page you are looking for does not exist or has moved."
    />
  );
}

function ErrorShell({
  icon,
  code,
  title,
  description,
}: {
  icon: React.ReactNode;
  code: string;
  title: string;
  description: string;
}) {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-forest-950 px-4 text-center">
      <div className="rounded-full bg-forest-900 p-4 ring-1 ring-forest-700">{icon}</div>
      <p className="mt-6 font-mono text-sm text-ink-faint">{code}</p>
      <h1 className="mt-2 text-2xl font-semibold text-ink">{title}</h1>
      <p className="mt-3 max-w-sm text-sm text-ink-muted">{description}</p>
      <Link
        to="/dashboard"
        className="mt-8 rounded-lg bg-lilac-300 px-5 py-2.5 text-sm font-medium text-forest-950 transition-colors hover:bg-lilac-200"
      >
        Go to dashboard
      </Link>
    </div>
  );
}
