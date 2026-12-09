import type { Request, Response } from 'express';
import { config } from '../config/env.js';
import { fileService } from '../services/file.service.js';
import { sendSuccess } from '../utils/envelope.js';
import { unauthorizedError } from '../utils/errors.js';

export const fileController = {
  limits(_req: Request, res: Response): void {
    sendSuccess(res, {
      message: 'Upload limits retrieved',
      data: {
        maxFileSizeBytes: config.UPLOAD_MAX_BYTES,
        allowedMimeTypes: config.UPLOAD_ALLOWED_MIME_TYPES,
        allowedExtensions: config.UPLOAD_ALLOWED_EXTENSIONS,
      },
    });
  },

  async upload(req: Request, res: Response): Promise<void> {
    if (!req.user) {
      throw unauthorizedError('Authentication required');
    }

    const result = await fileService.processUpload({
      userId: req.user.id,
      userEmail: req.user.email,
      file: req.file,
    });

    sendSuccess(res, {
      status: 201,
      message: 'File uploaded',
      data: result,
    });
  },
};
