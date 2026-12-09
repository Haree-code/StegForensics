import { client, unwrapData, unwrap } from '@/api/client';
import type { AuthUser } from '@/types/api';
import type { LoginValues, RegisterValues, UpdateProfileValues } from '@/schemas/auth';

export const authApi = {
  me: (signal?: AbortSignal) => unwrapData<AuthUser>(client.get('/auth/me', { signal })),

  login: (values: LoginValues) =>
    unwrapData<AuthUser>(client.post('/auth/login', values)),

  register: (values: Omit<RegisterValues, 'confirmPassword'>) =>
    unwrapData<AuthUser>(client.post('/auth/register', values)),

  logout: () => unwrapData<unknown>(client.post('/auth/logout')),

  refresh: () => unwrapData<unknown>(client.post('/auth/refresh')),

  forgotPassword: (email: string) =>
    unwrapData<unknown>(client.post('/auth/forgot-password', { email })),

  resetPassword: (token: string, password: string) =>
    unwrapData<unknown>(client.post('/auth/reset-password', { token, password })),

  updateProfile: (values: UpdateProfileValues) =>
    unwrapData<AuthUser>(client.patch('/auth/me', values)),

  changePassword: (currentPassword: string, newPassword: string) =>
    unwrapData<unknown>(client.patch('/auth/password', { currentPassword, newPassword })),
};

export interface Envelope<T> {
  success: boolean;
  message?: string;
  data: T;
  pagination?: unknown;
}

export { unwrap };
