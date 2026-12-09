import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { detectImageMagicBytes } from '../../utils/fileSecurity.js';
import type { IdentifiedFile } from '../types.js';

export async function identifyFile(filePath: string, originalFilename?: string): Promise<IdentifiedFile> {
  const buf = await fs.readFile(filePath);
  const sha256 = crypto.createHash('sha256').update(buf).digest('hex');
  const detected = detectImageMagicBytes(buf.subarray(0, 16));

  return {
    filePath,
    filename: originalFilename ?? path.basename(filePath),
    sizeBytes: buf.length,
    sha256,
    detectedType: detected?.type ?? 'unknown',
    mimeType: detected?.mime ?? 'application/octet-stream',
  };
}
