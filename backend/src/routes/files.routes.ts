import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Router, type RequestHandler } from 'express';
import multer from 'multer';
import { config } from '../config/env.js';
import { fileController } from '../controllers/file.controller.js';
import { requireAuth } from '../middleware/auth.js';
import { requireCsrf } from '../middleware/csrf.js';

const uploadDir = path.resolve(config.UPLOAD_DIR);

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    fs.mkdirSync(uploadDir, { recursive: true });
    cb(null, uploadDir);
  },
  filename: (_req, _file, cb) => {
    cb(null, `${crypto.randomUUID()}.bin`);
  },
});

const uploadMiddleware = multer({
  storage,
  limits: {
    fileSize: config.UPLOAD_MAX_BYTES,
    files: 1,
  },
});

const asyncHandler = (fn: (req: Parameters<RequestHandler>[0], res: Parameters<RequestHandler>[1]) => Promise<void> | void): RequestHandler =>
  (req, res, next) => {
    Promise.resolve(fn(req, res)).catch(next);
  };

export const filesRouter = Router();

filesRouter.get('/limits', asyncHandler(fileController.limits));

filesRouter.post(
  '/upload',
  requireAuth,
  requireCsrf,
  uploadMiddleware.single('file'),
  asyncHandler(fileController.upload),
);
