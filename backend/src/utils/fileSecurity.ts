import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { config } from '../config/env.js';
import { AppError } from './errors.js';

export interface DetectedImageType {
  type: 'png' | 'jpeg' | 'gif' | 'bmp' | 'webp' | 'tiff';
  mime: string;
  extensions: readonly string[];
}

export function validateOriginalFilename(rawName: string): { filename: string; extension: string } {
  if (!rawName || rawName.length > 255) {
    throw new AppError({
      status: 422,
      message: 'Invalid filename.',
      code: 'INVALID_FILENAME',
    });
  }

  // Reject NUL bytes, control chars, path separators, and traversal segments
  const hasControlOrPath = [...rawName].some((ch) => {
    const code = ch.charCodeAt(0);
    return code < 32 || code === 127 || ch === '/' || ch === '\\';
  });
  if (hasControlOrPath || rawName.includes('..')) {
    throw new AppError({
      status: 422,
      message: 'Filename contains invalid path characters.',
      code: 'INVALID_FILENAME',
    });
  }

  const base = path.basename(rawName);
  if (base !== rawName || base.startsWith('.')) {
    throw new AppError({
      status: 422,
      message: 'Invalid filename.',
      code: 'INVALID_FILENAME',
    });
  }

  const parts = base.split('.');
  if (parts.length !== 2 || parts[0].length === 0) {
    throw new AppError({
      status: 422,
      message: 'Double extensions and extensionless filenames are not permitted.',
      code: 'INVALID_EXTENSION',
    });
  }

  const ext = `.${parts[1].toLowerCase()}`;
  if (!config.UPLOAD_ALLOWED_EXTENSIONS.includes(ext)) {
    throw new AppError({
      status: 422,
      message: 'Unsupported file extension.',
      code: 'UNSUPPORTED_FILE_TYPE',
    });
  }

  return { filename: base, extension: ext };
}

export function detectImageMagicBytes(buf: Buffer): DetectedImageType | null {
  if (buf.length >= 8) {
    // PNG: 89 50 4E 47 0D 0A 1A 0A
    if (
      buf[0] === 0x89 &&
      buf[1] === 0x50 &&
      buf[2] === 0x4e &&
      buf[3] === 0x47 &&
      buf[4] === 0x0d &&
      buf[5] === 0x0a &&
      buf[6] === 0x1a &&
      buf[7] === 0x0a
    ) {
      return { type: 'png', mime: 'image/png', extensions: ['.png'] };
    }
  }

  if (buf.length >= 3) {
    // JPEG: FF D8 FF
    if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
      return { type: 'jpeg', mime: 'image/jpeg', extensions: ['.jpg', '.jpeg'] };
    }
  }

  if (buf.length >= 6) {
    // GIF87a / GIF89a
    const sig = buf.subarray(0, 6).toString('ascii');
    if (sig === 'GIF87a' || sig === 'GIF89a') {
      return { type: 'gif', mime: 'image/gif', extensions: ['.gif'] };
    }
  }

  if (buf.length >= 12) {
    // WEBP: RIFF....WEBP
    if (
      buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
      buf.subarray(8, 12).toString('ascii') === 'WEBP'
    ) {
      return { type: 'webp', mime: 'image/webp', extensions: ['.webp'] };
    }
  }

  if (buf.length >= 4) {
    // TIFF little-endian (II*\0) or big-endian (MM\0*)
    if (
      (buf[0] === 0x49 && buf[1] === 0x49 && buf[2] === 0x2a && buf[3] === 0x00) ||
      (buf[0] === 0x4d && buf[1] === 0x4d && buf[2] === 0x00 && buf[3] === 0x2a)
    ) {
      return { type: 'tiff', mime: 'image/tiff', extensions: ['.tiff', '.tif'] };
    }
  }

  if (buf.length >= 2) {
    // BMP: BM
    if (buf[0] === 0x42 && buf[1] === 0x4d) {
      return { type: 'bmp', mime: 'image/bmp', extensions: ['.bmp'] };
    }
  }

  return null;
}

export async function inspectFileSignatureAndHash(
  filePath: string,
  expectedExtension: string,
): Promise<{ detected: DetectedImageType; sha256: string }> {
  const handle = await fs.open(filePath, 'r');
  try {
    const header = Buffer.alloc(16);
    const { bytesRead } = await handle.read(header, 0, 16, 0);
    if (bytesRead === 0) {
      throw new AppError({
        status: 422,
        message: 'Uploaded file is empty.',
        code: 'EMPTY_FILE',
      });
    }

    const detected = detectImageMagicBytes(header.subarray(0, bytesRead));
    if (!detected || !config.UPLOAD_ALLOWED_MIME_TYPES.includes(detected.mime)) {
      throw new AppError({
        status: 422,
        message: 'File signature does not match a supported image format.',
        code: 'INVALID_FILE_SIGNATURE',
      });
    }

    if (!detected.extensions.includes(expectedExtension)) {
      throw new AppError({
        status: 422,
        message: 'File extension does not match actual file signature.',
        code: 'EXTENSION_SIGNATURE_MISMATCH',
      });
    }
  } finally {
    await handle.close();
  }

  const content = await fs.readFile(filePath);
  const sha256 = crypto.createHash('sha256').update(content).digest('hex');
  const detected = detectImageMagicBytes(content.subarray(0, 16))!;
  return { detected, sha256 };
}

export async function safeUnlink(filePath: string): Promise<void> {
  try {
    await fs.unlink(filePath);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'ENOENT') {
      throw err;
    }
  }
}

export function resolveSafeStoragePath(storedFilename: string): string {
  const root = path.resolve(config.UPLOAD_DIR);
  const target = path.resolve(root, storedFilename);
  if (!target.startsWith(root + path.sep)) {
    throw new AppError({
      status: 400,
      message: 'Invalid storage path',
      code: 'INVALID_PATH',
    });
  }
  return target;
}
