import crypto from 'node:crypto';
import type { Request, Response, NextFunction } from 'express';
import { config } from '../config/env.js';
import { forbiddenError } from '../utils/errors.js';

export function requireCsrf(req: Request, _res: Response, next: NextFunction): void {
  const cookieToken = req.cookies?.[config.CSRF_COOKIE_NAME];
  const headerToken = req.header(config.CSRF_HEADER_NAME);

  if (
    typeof cookieToken !== 'string' ||
    typeof headerToken !== 'string' ||
    cookieToken.length === 0 ||
    headerToken.length === 0
  ) {
    next(forbiddenError('Missing CSRF token'));
    return;
  }

  const a = Buffer.from(cookieToken, 'utf8');
  const b = Buffer.from(headerToken, 'utf8');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    next(forbiddenError('Invalid CSRF token'));
    return;
  }

  next();
}
