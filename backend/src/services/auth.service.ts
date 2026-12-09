import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import { config } from '../config/env.js';
import { userRepository, toPublicUser, type PublicUser } from '../repositories/user.repository.js';
import { sessionRepository } from '../repositories/session.repository.js';
import { passwordResetRepository } from '../repositories/passwordReset.repository.js';
import { logRepository } from '../repositories/log.repository.js';
import { AppError, forbiddenError, unauthorizedError } from '../utils/errors.js';
import { generateOpaqueToken, hashToken, signAccessToken } from '../utils/tokens.js';

// Precomputed bcrypt hash used when an email does not exist to keep login timing uniform.
const DUMMY_BCRYPT_HASH = '$2a$12$C6UzMDM.H6dfI/f/IKcEeO6Q4r1Q5mY9v6j5nP9k3dT2x0eQ8x1XK';

function refreshExpiryDate(): Date {
  return new Date(Date.now() + config.JWT_REFRESH_TTL_DAYS * 24 * 60 * 60 * 1000);
}

export interface AuthSessionResult {
  user: PublicUser;
  accessToken: string;
  refreshToken: string;
}

export const authService = {
  async register(input: { name: string; email: string; password: string }): Promise<AuthSessionResult> {
    const existing = await userRepository.findByEmail(input.email);
    if (existing) {
      throw new AppError({
        status: 409,
        message: 'An account with this email already exists.',
        code: 'EMAIL_EXISTS',
        errors: [{ field: 'email', message: 'An account with this email already exists.', code: 'EMAIL_EXISTS' }],
      });
    }

    const passwordHash = await bcrypt.hash(input.password, config.BCRYPT_COST);
    const user = await userRepository.create({
      name: input.name,
      email: input.email,
      passwordHash,
      role: 'USER',
    });

    const familyId = crypto.randomUUID();
    const refreshToken = generateOpaqueToken();
    await sessionRepository.createRefreshToken({
      userId: user.id,
      familyId,
      tokenHash: hashToken(refreshToken),
      expiresAt: refreshExpiryDate(),
    });

    const accessToken = signAccessToken({ sub: user.id, role: user.role, familyId });

    await logRepository.record({
      level: 'INFO',
      action: 'AUTH_REGISTER',
      actor: user.email,
      userId: user.id,
      detail: 'New user registered',
    });

    return { user: toPublicUser(user), accessToken, refreshToken };
  },

  async login(input: { email: string; password: string }): Promise<AuthSessionResult> {
    const user = await userRepository.findByEmail(input.email);
    const hashToCompare = user ? user.passwordHash : DUMMY_BCRYPT_HASH;
    const valid = await bcrypt.compare(input.password, hashToCompare);

    if (!user || !valid || user.status !== 'ACTIVE') {
      await logRepository.record({
        level: 'WARN',
        action: 'AUTH_LOGIN_FAILED',
        actor: input.email,
        userId: user?.id ?? null,
        detail: user?.status === 'SUSPENDED' ? 'Suspended account login attempt' : 'Invalid credentials',
      });
      throw unauthorizedError('Invalid credentials');
    }

    const familyId = crypto.randomUUID();
    const refreshToken = generateOpaqueToken();
    await sessionRepository.createRefreshToken({
      userId: user.id,
      familyId,
      tokenHash: hashToken(refreshToken),
      expiresAt: refreshExpiryDate(),
    });

    const accessToken = signAccessToken({ sub: user.id, role: user.role, familyId });

    await logRepository.record({
      level: 'INFO',
      action: 'AUTH_LOGIN',
      actor: user.email,
      userId: user.id,
      detail: 'User signed in',
    });

    return { user: toPublicUser(user), accessToken, refreshToken };
  },

  async refresh(rawRefreshToken: string | undefined): Promise<{ accessToken: string; refreshToken: string }> {
    if (!rawRefreshToken) {
      throw unauthorizedError('Refresh token required');
    }

    const existing = await sessionRepository.findByHash(hashToken(rawRefreshToken));
    if (!existing) {
      throw unauthorizedError('Invalid refresh token');
    }

    if (existing.revokedAt !== null) {
      await sessionRepository.revokeFamily(existing.familyId);
      await logRepository.record({
        level: 'WARN',
        action: 'AUTH_REFRESH_REUSE_DETECTED',
        userId: existing.userId,
        detail: `Revoked session family ${existing.familyId} due to token reuse`,
      });
      throw unauthorizedError('Session revoked');
    }

    if (new Date(existing.expiresAt).getTime() <= Date.now()) {
      await sessionRepository.revokeFamily(existing.familyId);
      throw unauthorizedError('Refresh token expired');
    }

    const user = await userRepository.findById(existing.userId);
    if (!user || user.status !== 'ACTIVE') {
      await sessionRepository.revokeFamily(existing.familyId);
      throw unauthorizedError('Account unavailable');
    }

    const newRefreshToken = generateOpaqueToken();
    await sessionRepository.rotateToken({
      oldTokenId: existing.id,
      userId: user.id,
      familyId: existing.familyId,
      newTokenHash: hashToken(newRefreshToken),
      newExpiresAt: refreshExpiryDate(),
    });

    const accessToken = signAccessToken({
      sub: user.id,
      role: user.role,
      familyId: existing.familyId,
    });

    return { accessToken, refreshToken: newRefreshToken };
  },

  async logout(userId: string, familyId?: string, actorEmail?: string): Promise<void> {
    if (familyId) {
      await sessionRepository.revokeFamily(familyId);
    } else {
      await sessionRepository.revokeAllForUser(userId);
    }
    await logRepository.record({
      level: 'INFO',
      action: 'AUTH_LOGOUT',
      actor: actorEmail ?? null,
      userId,
      detail: 'User signed out',
    });
  },

  async updateProfile(userId: string, input: { name: string; email: string }): Promise<PublicUser> {
    const existingByEmail = await userRepository.findByEmail(input.email);
    if (existingByEmail && existingByEmail.id !== userId) {
      throw new AppError({
        status: 409,
        message: 'This email is already in use.',
        code: 'EMAIL_EXISTS',
        errors: [{ field: 'email', message: 'This email is already in use.', code: 'EMAIL_EXISTS' }],
      });
    }

    const updated = await userRepository.updateProfile(userId, input);
    if (!updated) {
      throw unauthorizedError('Account not found');
    }

    await logRepository.record({
      level: 'INFO',
      action: 'AUTH_PROFILE_UPDATED',
      actor: updated.email,
      userId: updated.id,
      detail: 'Profile details updated',
    });

    return toPublicUser(updated);
  },

  async changePassword(userId: string, input: { currentPassword: string; newPassword: string }): Promise<void> {
    const user = await userRepository.findById(userId);
    if (!user || user.status !== 'ACTIVE') {
      throw unauthorizedError('Account not found');
    }

    const matchesCurrent = await bcrypt.compare(input.currentPassword, user.passwordHash);
    if (!matchesCurrent) {
      throw forbiddenError('Current password is incorrect');
    }

    if (input.currentPassword === input.newPassword) {
      throw new AppError({
        status: 422,
        message: 'New password must be different from your current password.',
        code: 'PASSWORD_UNCHANGED',
        errors: [
          {
            field: 'newPassword',
            message: 'New password must be different from your current password.',
            code: 'PASSWORD_UNCHANGED',
          },
        ],
      });
    }

    const nextHash = await bcrypt.hash(input.newPassword, config.BCRYPT_COST);
    await userRepository.updatePassword(user.id, nextHash);
    await sessionRepository.revokeAllForUser(user.id);

    await logRepository.record({
      level: 'INFO',
      action: 'AUTH_PASSWORD_CHANGED',
      actor: user.email,
      userId: user.id,
      detail: 'Password changed and all refresh sessions revoked',
    });
  },

  async forgotPassword(email: string): Promise<void> {
    const user = await userRepository.findByEmail(email);
    if (!user || user.status !== 'ACTIVE') {
      return;
    }

    await passwordResetRepository.invalidateForUser(user.id);
    const rawToken = generateOpaqueToken();
    const expiresAt = new Date(Date.now() + config.RESET_TOKEN_TTL_MINUTES * 60 * 1000);
    await passwordResetRepository.create({
      userId: user.id,
      tokenHash: hashToken(rawToken),
      expiresAt,
    });

    await logRepository.record({
      level: 'INFO',
      action: 'AUTH_PASSWORD_RESET_REQUESTED',
      actor: user.email,
      userId: user.id,
      detail: 'Password reset token issued',
    });
  },

  async resetPassword(input: { token: string; password: string }): Promise<void> {
    const record = await passwordResetRepository.findValidByHash(hashToken(input.token));
    if (!record) {
      throw new AppError({
        status: 400,
        message: 'Invalid or expired password reset token.',
        code: 'INVALID_RESET_TOKEN',
      });
    }

    const user = await userRepository.findById(record.userId);
    if (!user || user.status !== 'ACTIVE') {
      throw new AppError({
        status: 400,
        message: 'Invalid or expired password reset token.',
        code: 'INVALID_RESET_TOKEN',
      });
    }

    const nextHash = await bcrypt.hash(input.password, config.BCRYPT_COST);
    await userRepository.updatePassword(user.id, nextHash);
    await passwordResetRepository.markUsed(record.id);
    await passwordResetRepository.invalidateForUser(user.id);
    await sessionRepository.revokeAllForUser(user.id);

    await logRepository.record({
      level: 'INFO',
      action: 'AUTH_PASSWORD_RESET_COMPLETED',
      actor: user.email,
      userId: user.id,
      detail: 'Password reset completed and all sessions revoked',
    });
  },
};
