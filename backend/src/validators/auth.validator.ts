import type { Request, Response, NextFunction } from 'express';
import { body, type ValidationChain } from 'express-validator';
import { config } from '../config/env.js';
import { sendError } from '../utils/envelope.js';

export function rejectUnexpectedFields(allowed: readonly string[]) {
  const allowedSet = new Set(allowed);
  return (req: Request, res: Response, next: NextFunction): void => {
    if (typeof req.body !== 'object' || req.body === null || Array.isArray(req.body)) {
      sendError(res, {
        status: 422,
        message: 'Validation failed',
        code: 'VALIDATION_ERROR',
        errors: [{ message: 'Request body must be a JSON object', code: 'INVALID_BODY' }],
      });
      return;
    }
    const unexpected = Object.keys(req.body as Record<string, unknown>).filter((k) => !allowedSet.has(k));
    if (unexpected.length > 0) {
      sendError(res, {
        status: 422,
        message: 'Validation failed',
        code: 'UNEXPECTED_FIELDS',
        errors: unexpected.map((field) => ({
          field,
          message: `Unexpected field: ${field}`,
          code: 'UNEXPECTED_FIELD',
        })),
      });
      return;
    }
    next();
  };
}

function noNulBytes(value: unknown): boolean {
  return typeof value === 'string' && !value.includes('\0');
}

function emailChain(field = 'email'): ValidationChain {
  return body(field)
    .isString()
    .withMessage('Email is required')
    .custom(noNulBytes)
    .withMessage('Invalid characters in email')
    .trim()
    .notEmpty()
    .withMessage('Email is required')
    .isLength({ max: 254 })
    .withMessage('Email must be at most 254 characters')
    .isEmail({ allow_utf8_local_part: false })
    .withMessage('Enter a valid email address')
    .normalizeEmail({ gmail_remove_dots: false });
}

function nameChain(field = 'name'): ValidationChain {
  return body(field)
    .isString()
    .withMessage('Name is required')
    .custom(noNulBytes)
    .withMessage('Invalid characters in name')
    .trim()
    .isLength({ min: 2, max: 80 })
    .withMessage('Name must be between 2 and 80 characters');
}

function passwordPolicyChain(field: string): ValidationChain {
  return body(field)
    .isString()
    .withMessage('Password is required')
    .custom(noNulBytes)
    .withMessage('Invalid characters in password')
    .isLength({ min: config.PASSWORD_MIN_LENGTH, max: 128 })
    .withMessage(`Password must be at least ${config.PASSWORD_MIN_LENGTH} characters`)
    .matches(/[a-z]/)
    .withMessage('Include a lowercase letter')
    .matches(/[A-Z]/)
    .withMessage('Include an uppercase letter')
    .matches(/[0-9]/)
    .withMessage('Include a number')
    .matches(/[^A-Za-z0-9]/)
    .withMessage('Include a special character');
}

function optionalConfirmPasswordChain(passwordField: string): ValidationChain {
  return body('confirmPassword')
    .optional()
    .isString()
    .withMessage('Confirm your password')
    .custom((value, { req }) => value === (req.body as Record<string, unknown>)[passwordField])
    .withMessage('Passwords do not match');
}

export const registerRules: ValidationChain[] = [
  nameChain('name'),
  emailChain('email'),
  passwordPolicyChain('password'),
  optionalConfirmPasswordChain('password'),
];

export const loginRules: ValidationChain[] = [
  emailChain('email'),
  body('password')
    .isString()
    .withMessage('Password is required')
    .custom(noNulBytes)
    .withMessage('Invalid characters in password')
    .notEmpty()
    .withMessage('Password is required'),
];

export const updateProfileRules: ValidationChain[] = [
  nameChain('name'),
  emailChain('email'),
];

export const changePasswordRules: ValidationChain[] = [
  body('currentPassword')
    .isString()
    .withMessage('Current password is required')
    .custom(noNulBytes)
    .withMessage('Invalid characters')
    .notEmpty()
    .withMessage('Current password is required'),
  passwordPolicyChain('newPassword'),
  optionalConfirmPasswordChain('newPassword'),
];

export const forgotPasswordRules: ValidationChain[] = [emailChain('email')];

export const resetPasswordRules: ValidationChain[] = [
  body('token')
    .isString()
    .withMessage('Reset token is required')
    .custom(noNulBytes)
    .withMessage('Invalid token')
    .trim()
    .notEmpty()
    .withMessage('Reset token is required')
    .isLength({ max: 256 })
    .withMessage('Invalid reset token'),
  passwordPolicyChain('password'),
  optionalConfirmPasswordChain('password'),
];
