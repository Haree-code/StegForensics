import { Router, type RequestHandler } from 'express';
import { authController } from '../controllers/auth.controller.js';
import { requireAuth } from '../middleware/auth.js';
import { requireCsrf } from '../middleware/csrf.js';
import { authRateLimiter } from '../middleware/rateLimit.js';
import { validate } from '../middleware/validate.js';
import {
  changePasswordRules,
  forgotPasswordRules,
  loginRules,
  registerRules,
  rejectUnexpectedFields,
  resetPasswordRules,
  updateProfileRules,
} from '../validators/auth.validator.js';

const asyncHandler = (fn: (req: Parameters<RequestHandler>[0], res: Parameters<RequestHandler>[1]) => Promise<void> | void): RequestHandler =>
  (req, res, next) => {
    Promise.resolve(fn(req, res)).catch(next);
  };

export const authRouter = Router();

authRouter.get('/csrf', asyncHandler(authController.csrf));

authRouter.post(
  '/register',
  authRateLimiter,
  rejectUnexpectedFields(['name', 'email', 'password', 'confirmPassword']),
  validate(registerRules),
  asyncHandler(authController.register),
);

authRouter.post(
  '/login',
  authRateLimiter,
  rejectUnexpectedFields(['email', 'password']),
  validate(loginRules),
  asyncHandler(authController.login),
);

authRouter.post('/logout', requireAuth, requireCsrf, asyncHandler(authController.logout));

authRouter.post('/refresh', authRateLimiter, asyncHandler(authController.refresh));

authRouter.get('/me', requireAuth, asyncHandler(authController.me));

authRouter.patch(
  '/me',
  requireAuth,
  requireCsrf,
  rejectUnexpectedFields(['name', 'email']),
  validate(updateProfileRules),
  asyncHandler(authController.updateProfile),
);

authRouter.patch(
  '/password',
  requireAuth,
  requireCsrf,
  rejectUnexpectedFields(['currentPassword', 'newPassword', 'confirmPassword']),
  validate(changePasswordRules),
  asyncHandler(authController.changePassword),
);

authRouter.post(
  '/forgot-password',
  authRateLimiter,
  rejectUnexpectedFields(['email']),
  validate(forgotPasswordRules),
  asyncHandler(authController.forgotPassword),
);

authRouter.post(
  '/reset-password',
  authRateLimiter,
  rejectUnexpectedFields(['token', 'password', 'confirmPassword']),
  validate(resetPasswordRules),
  asyncHandler(authController.resetPassword),
);
