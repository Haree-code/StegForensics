import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { authApi } from '@/api/auth.api';
import { setAuthFailureHandler } from '@/api/client';
import type { AuthUser } from '@/types/api';
import { env } from '@/config/env';

interface AuthContextValue {
  user: AuthUser | null;
  /** null = session probe still in flight. */
  status: 'loading' | 'authenticated' | 'unauthenticated';
  refreshUser: () => Promise<void>;
  login: (user: AuthUser) => void;
  logout: () => Promise<void>;
}

export const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [status, setStatus] = useState<AuthContextValue['status']>('loading');
  const mounted = useRef(true);

  const refreshUser = useCallback(async () => {
    try {
      const me = await authApi.me();
      if (!mounted.current) return;
      setUser(me);
      setStatus('authenticated');
    } catch {
      if (!mounted.current) return;
      setUser(null);
      setStatus('unauthenticated');
    }
  }, []);

  useEffect(() => {
    mounted.current = true;
    const timer = window.setTimeout(refreshUser, env.sessionProbeDelayMs);
    setAuthFailureHandler(() => {
      setUser(null);
      setStatus('unauthenticated');
    });
    return () => {
      mounted.current = false;
      window.clearTimeout(timer);
      setAuthFailureHandler(null);
    };
  }, [refreshUser]);

  const login = useCallback((nextUser: AuthUser) => {
    setUser(nextUser);
    setStatus('authenticated');
  }, []);

  const logout = useCallback(async () => {
    try {
      await authApi.logout();
    } finally {
      setUser(null);
      setStatus('unauthenticated');
    }
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({ user, status, refreshUser, login, logout }),
    [user, status, refreshUser, login, logout],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
