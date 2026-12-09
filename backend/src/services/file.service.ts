import { config } from '../config/env.js';
import { fileRepository } from '../repositories/file.repository.js';
import { logRepository } from '../repositories/log.repository.js';
import { AppError } from '../utils/errors.js';
import {
  inspectFileSignatureAndHash,
  safeUnlink,
  validateOriginalFilename,
} from '../utils/fileSecurity.js';

export const fileService = {
  async processUpload(input: {
    userId: string;
    userEmail: string;
    file?: Express.Multer.File;
  }): Promise<{ fileId: string; filename: string; sizeBytes: number }> {
    const file = input.file;
    if (!file) {
      throw new AppError({
        status: 422,
        message: 'No file provided.',
        code: 'FILE_REQUIRED',
      });
    }

    try {
      const { filename, extension } = validateOriginalFilename(file.originalname);

      if (file.size <= 0) {
        throw new AppError({
          status: 422,
          message: 'Uploaded file is empty.',
          code: 'EMPTY_FILE',
        });
      }

      if (file.size > config.UPLOAD_MAX_BYTES) {
        throw new AppError({
          status: 413,
          message: 'Uploaded file exceeds the maximum allowed size.',
          code: 'FILE_TOO_LARGE',
        });
      }

      const { detected, sha256 } = await inspectFileSignatureAndHash(file.path, extension);

      const saved = await fileRepository.create({
        userId: input.userId,
        originalFilename: filename,
        storedFilename: file.filename,
        storagePath: file.path,
        mimeType: detected.mime,
        detectedType: detected.type,
        sizeBytes: file.size,
        sha256,
      });

      await logRepository.record({
        level: 'INFO',
        action: 'FILE_UPLOADED',
        actor: input.userEmail,
        userId: input.userId,
        detail: `Uploaded ${filename} (${detected.type}, ${file.size} bytes)`,
      });

      return {
        fileId: saved.id,
        filename: saved.originalFilename,
        sizeBytes: saved.sizeBytes,
      };
    } catch (err) {
      await safeUnlink(file.path);
      throw err;
    }
  },
};
