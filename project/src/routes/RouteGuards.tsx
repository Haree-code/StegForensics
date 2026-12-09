import { Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '@/context/AuthContext';
import type { ReactNode } from 'react';

function FullPageSpinner() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-forest-950" role="status" aria-label="Loading">
      <div className="h-10 w-10 animate-spin rounded-full border-2 border-forest-700 border-t-lilac-300" />
    </div>
  );
}

/** UX-level gate only — the backend remains the source of authorization. */
export function ProtectedRoute({ children }: { children: ReactNode }) {
  const { status } = useAuth();
  const location = useLocation();

  if (status === 'loading') return <FullPageSpinner />;
  if (status === 'unauthenticated') {
    return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  }
  return <>{children}</>;
}

export function RoleRoute({ children, role = 'ADMIN' }: { children: ReactNode; role?: string }) {
  const { user, status } = useAuth();
  const location = useLocation();

  if (status === 'loading') return <FullPageSpinner />;
  if (status === 'unauthenticated') {
    return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  }
  if (user?.role !== role) return <Navigate to="/forbidden" replace />;
  return <>{children}</>;
}
