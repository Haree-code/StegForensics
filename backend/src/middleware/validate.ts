import type { Request, Response, NextFunction } from 'express';
import { validationResult, type ValidationChain } from 'express-validator';
import { sendError } from '../utils/envelope.js';

export function validate(chains: ValidationChain[]) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    for (const chain of chains) {
      await chain.run(req);
    }

    const result = validationResult(req);
    if (result.isEmpty()) {
      next();
      return;
    }

    const errors = result.array({ onlyFirstError: true }).map((item) => {
      const field = item.type === 'field' ? item.path : undefined;
      return {
        field,
        message: String(item.msg),
        code: 'VALIDATION_ERROR',
      };
    });

    sendError(res, {
      status: 422,
      message: 'Validation failed',
      code: 'VALIDATION_ERROR',
      errors,
    });
  };
}
