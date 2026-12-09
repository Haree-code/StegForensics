import type { Request, Response, NextFunction } from 'express';
import { userRepository, type UserRecord, type UserRole } from '../repositories/user.repository.js';
import { forbiddenError, unauthorizedError } from '../utils/errors.js';
import { verifyAccessToken } from '../utils/tokens.js';
import { config } from '../config/env.js';

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: UserRecord;
      sessionFamilyId?: string;
    }
  }
}

export async function requireAuth(req: Request, _res: Response, next: NextFunction): Promise<void> {
  try {
    const token = req.cookies?.[config.ACCESS_COOKIE_NAME];
    if (typeof token !== 'string' || token.length === 0) {
      next(unauthorizedError('Authentication required'));
      return;
    }

    const payload = verifyAccessToken(token);
    const user = await userRepository.findById(payload.sub);
    if (!user || user.status !== 'ACTIVE') {
      next(unauthorizedError('Authentication required'));
      return;
    }

    req.user = user;
    req.sessionFamilyId = payload.familyId;
    next();
  } catch {
    next(unauthorizedError('Invalid or expired session'));
  }
}

export function requireRole(...allowedRoles: UserRole[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.user) {
      next(unauthorizedError('Authentication required'));
      return;
    }
    if (!allowedRoles.includes(req.user.role)) {
      next(forbiddenError('You do not have permission to perform this action'));
      return;
    }
    next();
  };
}
