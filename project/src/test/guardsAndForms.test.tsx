import { describe, it, expect, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import { ProtectedRoute, RoleRoute } from '@/routes/RouteGuards';
import { AuthContext } from '@/context/AuthContext';
import type { AuthUser } from '@/types/api';

interface AuthContextValue {
  user: AuthUser | null;
  status: 'loading' | 'authenticated' | 'unauthenticated';
  refreshUser: () => Promise<void>;
  login: (user: AuthUser) => void;
  logout: () => Promise<void>;
}

function renderWithAuth(auth: Partial<AuthContextValue>, initialEntry = '/private') {
  const value = {
    user: null,
    status: 'loading',
    refreshUser: vi.fn(),
    login: vi.fn(),
    logout: vi.fn(),
    ...auth,
  } as AuthContextValue;

  return render(
    <AuthContext.Provider value={value}>
      <MemoryRouter initialEntries={[initialEntry]}>
        <Routes>
          <Route path="/private" element={<ProtectedRoute><div>private content</div></ProtectedRoute>} />
          <Route path="/admin" element={<RoleRoute role="ADMIN"><div>admin content</div></RoleRoute>} />
          <Route path="/login" element={<div>login page</div>} />
          <Route path="/forbidden" element={<div>forbidden page</div>} />
        </Routes>
      </MemoryRouter>
    </AuthContext.Provider>,
  );
}

describe('ProtectedRoute', () => {
  it('shows a loading state while the session probe is in flight', () => {
    renderWithAuth({ status: 'loading' });
    expect(screen.queryByText('private content')).toBeNull();
    expect(screen.queryByText('login page')).toBeNull();
  });

  it('redirects unauthenticated users to login', async () => {
    renderWithAuth({ status: 'unauthenticated' });
    await waitFor(() => expect(screen.getByText('login page')).toBeInTheDocument());
    expect(screen.queryByText('private content')).toBeNull();
  });

  it('renders children when authenticated', () => {
    renderWithAuth({
      status: 'authenticated',
      user: { id: '1', email: 'a@b.com', name: 'A', role: 'USER' },
    });
    expect(screen.getByText('private content')).toBeInTheDocument();
  });
});

describe('RoleRoute', () => {
  it('blocks non-admin users and lands them on the forbidden page', async () => {
    renderWithAuth(
      { status: 'authenticated', user: { id: '1', email: 'a@b.com', name: 'A', role: 'USER' } },
      '/admin',
    );
    await waitFor(() => expect(screen.getByText('forbidden page')).toBeInTheDocument());
  });

  it('lets admins through', () => {
    renderWithAuth(
      { status: 'authenticated', user: { id: '2', email: 'a@b.com', name: 'A', role: 'ADMIN' } },
      '/admin',
    );
    expect(screen.getByText('admin content')).toBeInTheDocument();
  });
});

describe('register form validation', () => {
  it('shows inline Zod errors and does not submit when invalid', async () => {
    const { RegisterPage } = await import('@/pages/RegisterPage');
    const { ToastProvider } = await import('@/context/ToastContext');
    const { AuthProvider } = await import('@/context/AuthContext');
    const { authApi } = await import('@/api/auth.api');
    const registerSpy = vi.spyOn(authApi, 'register');

    render(
      <MemoryRouter initialEntries={['/register']}>
        <AuthProvider>
          <ToastProvider>
            <RegisterPage />
          </ToastProvider>
        </AuthProvider>
      </MemoryRouter>,
    );

    await userEvent.type(screen.getByLabelText('Email'), 'jane@example.com');
    await userEvent.type(screen.getByLabelText('Password'), 'Str0ng!Passw0rd');
    await userEvent.type(screen.getByLabelText('Confirm password'), 'Str0ng!Passw0rd');
    await userEvent.click(screen.getByRole('button', { name: 'Create account' }));

    await waitFor(() => expect(screen.getByText(/at least 2 characters/i)).toBeInTheDocument());
    expect(registerSpy).not.toHaveBeenCalled();
  });
});
