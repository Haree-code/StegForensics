import { useEffect } from 'react';
import { useLocation, matchPath } from 'react-router-dom';

const TITLES: [string, string][] = [
  ['/', 'Image forensics platform'],
  ['/login', 'Sign in'],
  ['/register', 'Create account'],
  ['/forgot-password', 'Reset password'],
  ['/reset-password', 'Set a new password'],
  ['/dashboard', 'Dashboard'],
  ['/upload', 'New analysis'],
  ['/history', 'Analysis history'],
  ['/profile', 'Profile'],
  ['/settings', 'Settings'],
  ['/analysis/:id/results', 'Results'],
  ['/analysis/:id', 'Analysis'],
  ['/admin', 'Admin dashboard'],
  ['/admin/users', 'Users'],
  ['/admin/logs', 'Logs'],
  ['/admin/analyses', 'All analyses'],
  ['/forbidden', 'Access denied'],
  ['/404', 'Page not found'],
];

/** Keeps the document title in sync with the current screen. */
export function usePageTitle(): void {
  const location = useLocation();
  useEffect(() => {
    const match = TITLES.find(([pattern]) => matchPath(pattern, location.pathname));
    document.title = match ? `${match[1]} — StegoForensics` : 'StegoForensics';
  }, [location.pathname]);
}
