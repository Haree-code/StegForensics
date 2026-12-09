import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AuthProvider } from '@/context/AuthContext';
import { ToastProvider } from '@/context/ToastContext';
import { ErrorBoundary } from '@/context/ErrorBoundary';
import { ProtectedRoute, RoleRoute } from '@/routes/RouteGuards';
import { AppLayout } from '@/components/layout/AppLayout';
import { usePageTitle } from '@/hooks/usePageTitle';
import { LandingPage } from '@/pages/LandingPage';
import { LoginPage } from '@/pages/LoginPage';
import { RegisterPage } from '@/pages/RegisterPage';
import { ForgotPasswordPage } from '@/pages/ForgotPasswordPage';
import { ResetPasswordPage } from '@/pages/ResetPasswordPage';
import { ForbiddenPage, NotFoundPage } from '@/pages/ErrorPages';
import { DashboardPage } from '@/pages/DashboardPage';
import { HistoryPage } from '@/pages/HistoryPage';
import { UploadPage } from '@/pages/UploadPage';
import { AnalysisProcessingPage } from '@/pages/AnalysisProcessingPage';
import { AnalysisResultsPage } from '@/pages/AnalysisResultsPage';
import { ProfilePage } from '@/pages/ProfilePage';
import { SettingsPage } from '@/pages/SettingsPage';
import { AdminDashboardPage } from '@/pages/admin/AdminDashboardPage';
import { AdminUsersPage } from '@/pages/admin/AdminUsersPage';
import { AdminLogsPage } from '@/pages/admin/AdminLogsPage';
import { AdminAnalysesPage } from '@/pages/admin/AdminAnalysesPage';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: (failureCount, error) => {
        const status = (error as { status?: number })?.status ?? 0;
        if (status >= 400 && status < 500) return false;
        return failureCount < 2;
      },
      refetchOnWindowFocus: false,
      staleTime: 30_000,
    },
  },
});

function Protected({ children }: { children: React.ReactNode }) {
  return (
    <ProtectedRoute>
      <AppLayout>{children}</AppLayout>
    </ProtectedRoute>
  );
}

function AdminOnly({ children }: { children: React.ReactNode }) {
  return (
    <RoleRoute role="ADMIN">
      <AppLayout>{children}</AppLayout>
    </RoleRoute>
  );
}

function TitleSync() {
  usePageTitle();
  return null;
}

export default function App() {
  return (
    <ErrorBoundary>
      <QueryClientProvider client={queryClient}>
        <BrowserRouter>
          <TitleSync />
          <AuthProvider>
            <ToastProvider>
              <Routes>
                <Route path="/" element={<LandingPage />} />
                <Route path="/login" element={<LoginPage />} />
                <Route path="/register" element={<RegisterPage />} />
                <Route path="/forgot-password" element={<ForgotPasswordPage />} />
                <Route path="/reset-password" element={<ResetPasswordPage />} />
                <Route path="/forbidden" element={<ForbiddenPage />} />

                <Route path="/dashboard" element={<Protected><DashboardPage /></Protected>} />
                <Route path="/upload" element={<Protected><UploadPage /></Protected>} />
                <Route path="/history" element={<Protected><HistoryPage /></Protected>} />
                <Route path="/profile" element={<Protected><ProfilePage /></Protected>} />
                <Route path="/settings" element={<Protected><SettingsPage /></Protected>} />
                <Route path="/analysis/:id" element={<Protected><AnalysisProcessingPage /></Protected>} />
                <Route path="/analysis/:id/results" element={<Protected><AnalysisResultsPage /></Protected>} />

                <Route path="/admin" element={<AdminOnly><AdminDashboardPage /></AdminOnly>} />
                <Route path="/admin/users" element={<AdminOnly><AdminUsersPage /></AdminOnly>} />
                <Route path="/admin/analyses" element={<AdminOnly><AdminAnalysesPage /></AdminOnly>} />
                <Route path="/admin/logs" element={<AdminOnly><AdminLogsPage /></AdminOnly>} />

                <Route path="/404" element={<NotFoundPage />} />
                <Route path="*" element={<Navigate to="/404" replace />} />
              </Routes>
            </ToastProvider>
          </AuthProvider>
        </BrowserRouter>
      </QueryClientProvider>
    </ErrorBoundary>
  );
}
