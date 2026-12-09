import type { Request, Response } from 'express';
import { config } from '../config/env.js';
import { toPublicUser } from '../repositories/user.repository.js';
import { authService } from '../services/auth.service.js';
import { sendSuccess } from '../utils/envelope.js';
import { unauthorizedError } from '../utils/errors.js';
import { clearAuthCookies, ensureCsrfCookie, setAuthCookies } from '../utils/tokens.js';

export const authController = {
  csrf(req: Request, res: Response): void {
    const csrfToken = ensureCsrfCookie(req, res);
    sendSuccess(res, {
      message: 'CSRF token issued',
      data: { csrfToken },
    });
  },

  async register(req: Request, res: Response): Promise<void> {
    const { name, email, password } = req.body as {
      name: string;
      email: string;
      password: string;
    };
    const result = await authService.register({ name, email, password });
    setAuthCookies(res, {
      accessToken: result.accessToken,
      refreshToken: result.refreshToken,
    });
    sendSuccess(res, {
      status: 201,
      message: 'Account created',
      data: result.user,
    });
  },

  async login(req: Request, res: Response): Promise<void> {
    const { email, password } = req.body as { email: string; password: string };
    const result = await authService.login({ email, password });
    setAuthCookies(res, {
      accessToken: result.accessToken,
      refreshToken: result.refreshToken,
    });
    sendSuccess(res, {
      message: 'Signed in',
      data: result.user,
    });
  },

  async logout(req: Request, res: Response): Promise<void> {
    if (!req.user) {
      throw unauthorizedError('Authentication required');
    }
    await authService.logout(req.user.id, req.sessionFamilyId, req.user.email);
    clearAuthCookies(res);
    sendSuccess(res, {
      message: 'Signed out',
      data: null,
    });
  },

  async refresh(req: Request, res: Response): Promise<void> {
    const rawRefresh = req.cookies?.[config.REFRESH_COOKIE_NAME] as string | undefined;
    const rotated = await authService.refresh(rawRefresh);
    setAuthCookies(res, {
      accessToken: rotated.accessToken,
      refreshToken: rotated.refreshToken,
      csrfToken: typeof req.cookies?.[config.CSRF_COOKIE_NAME] === 'string'
        ? (req.cookies[config.CSRF_COOKIE_NAME] as string)
        : undefined,
    });
    sendSuccess(res, {
      message: 'Session refreshed',
      data: null,
    });
  },

  me(req: Request, res: Response): void {
    if (!req.user) {
      throw unauthorizedError('Authentication required');
    }
    ensureCsrfCookie(req, res);
    sendSuccess(res, {
      message: 'Current user retrieved',
      data: toPublicUser(req.user),
    });
  },

  async updateProfile(req: Request, res: Response): Promise<void> {
    if (!req.user) {
      throw unauthorizedError('Authentication required');
    }
    const { name, email } = req.body as { name: string; email: string };
    const updated = await authService.updateProfile(req.user.id, { name, email });
    sendSuccess(res, {
      message: 'Profile updated',
      data: updated,
    });
  },

  async changePassword(req: Request, res: Response): Promise<void> {
    if (!req.user) {
      throw unauthorizedError('Authentication required');
    }
    const { currentPassword, newPassword } = req.body as {
      currentPassword: string;
      newPassword: string;
    };
    await authService.changePassword(req.user.id, { currentPassword, newPassword });
    sendSuccess(res, {
      message: 'Password updated',
      data: null,
    });
  },

  async forgotPassword(req: Request, res: Response): Promise<void> {
    const { email } = req.body as { email: string };
    await authService.forgotPassword(email);
    sendSuccess(res, {
      message: 'If an account with that email exists, a password reset link has been sent.',
      data: null,
    });
  },

  async resetPassword(req: Request, res: Response): Promise<void> {
    const { token, password } = req.body as { token: string; password: string };
    await authService.resetPassword({ token, password });
    sendSuccess(res, {
      message: 'Password has been reset',
      data: null,
    });
  },
};
