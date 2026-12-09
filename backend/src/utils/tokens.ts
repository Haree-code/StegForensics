import crypto from 'node:crypto';
import type { CookieOptions, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { config } from '../config/env.js';
import type { UserRole } from '../repositories/user.repository.js';

export interface AccessTokenPayload {
  sub: string;
  role: UserRole;
  familyId: string;
}

export function signAccessToken(payload: AccessTokenPayload): string {
  return jwt.sign(payload, config.JWT_ACCESS_SECRET, {
    expiresIn: config.JWT_ACCESS_TTL as jwt.SignOptions['expiresIn'],
  });
}

export function verifyAccessToken(token: string): AccessTokenPayload {
  const decoded = jwt.verify(token, config.JWT_ACCESS_SECRET);
  if (typeof decoded !== 'object' || decoded === null || typeof decoded.sub !== 'string') {
    throw new Error('Invalid access token payload');
  }
  const role = (decoded as Record<string, unknown>).role;
  const familyId = (decoded as Record<string, unknown>).familyId;
  if ((role !== 'USER' && role !== 'ADMIN') || typeof familyId !== 'string') {
    throw new Error('Invalid access token claims');
  }
  return { sub: decoded.sub, role, familyId };
}

export function generateOpaqueToken(): string {
  return crypto.randomBytes(32).toString('hex');
}

export function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function baseCookieOptions(): CookieOptions {
  return {
    secure: config.COOKIE_SECURE,
    sameSite: config.COOKIE_SAME_SITE,
    path: '/',
  };
}

export function setAuthCookies(
  res: Response,
  tokens: { accessToken: string; refreshToken: string; csrfToken?: string },
): string {
  const csrf = tokens.csrfToken ?? generateOpaqueToken();
  const base = baseCookieOptions();

  res.cookie(config.ACCESS_COOKIE_NAME, tokens.accessToken, {
    ...base,
    httpOnly: true,
  });

  res.cookie(config.REFRESH_COOKIE_NAME, tokens.refreshToken, {
    ...base,
    httpOnly: true,
    maxAge: config.JWT_REFRESH_TTL_DAYS * 24 * 60 * 60 * 1000,
  });

  res.cookie(config.CSRF_COOKIE_NAME, csrf, {
    ...base,
    httpOnly: false,
  });

  return csrf;
}

export function ensureCsrfCookie(req: Request, res: Response): string {
  const existing = req.cookies?.[config.CSRF_COOKIE_NAME];
  if (typeof existing === 'string' && existing.length >= 16) {
    return existing;
  }
  const csrf = generateOpaqueToken();
  res.cookie(config.CSRF_COOKIE_NAME, csrf, {
    ...baseCookieOptions(),
    httpOnly: false,
  });
  return csrf;
}

export function clearAuthCookies(res: Response): void {
  const base = baseCookieOptions();
  res.clearCookie(config.ACCESS_COOKIE_NAME, { ...base, httpOnly: true });
  res.clearCookie(config.REFRESH_COOKIE_NAME, { ...base, httpOnly: true });
  res.clearCookie(config.CSRF_COOKIE_NAME, { ...base, httpOnly: false });
}
