import { config } from '../config/env.js';
import { query } from '../db/pool.js';
import { resolveSafeStoragePath } from '../utils/fileSecurity.js';

export interface FileRecord {
  id: string;
  userId: string;
  originalFilename: string;
  storedFilename: string;
  storagePath: string;
  mimeType: string;
  detectedType: string;
  sizeBytes: number;
  sha256: string;
  expiresAt?: string;
  createdAt: string;
}

interface FileRow {
  id: string;
  user_id: string;
  original_filename: string;
  stored_name: string;
  detected_type: string;
  mime_type: string;
  size_bytes: string | number;
  sha256: string;
  expires_at: Date | string;
  deleted_at: Date | string | null;
  created_at: Date | string;
}

function mapFile(row: FileRow): FileRecord {
  return {
    id: row.id,
    userId: row.user_id,
    originalFilename: row.original_filename,
    storedFilename: row.stored_name,
    storagePath: resolveSafeStoragePath(row.stored_name),
    mimeType: row.mime_type,
    detectedType: row.detected_type,
    sizeBytes: Number(row.size_bytes),
    sha256: row.sha256,
    expiresAt: new Date(row.expires_at).toISOString(),
    createdAt: new Date(row.created_at).toISOString(),
  };
}

export const fileRepository = {
  async create(input: {
    userId: string;
    originalFilename: string;
    storedFilename: string;
    storagePath?: string;
    mimeType: string;
    detectedType: string;
    sizeBytes: number;
    sha256: string;
  }): Promise<FileRecord> {
    const res = await query<FileRow>(
      `INSERT INTO files (
        user_id, original_filename, stored_name, detected_type,
        mime_type, size_bytes, sha256, expires_at
      ) VALUES (
        $1, $2, $3, $4, $5, $6, $7,
        now() + make_interval(hours => $8)
      )
      RETURNING *`,
      [
        input.userId,
        input.originalFilename,
        input.storedFilename,
        input.detectedType,
        input.mimeType,
        input.sizeBytes,
        input.sha256,
        config.FILE_RETENTION_HOURS,
      ],
    );
    return mapFile(res.rows[0]);
  },

  async findByIdForUser(id: string, userId: string): Promise<FileRecord | null> {
    const res = await query<FileRow>(
      `SELECT * FROM files
       WHERE id = $1 AND user_id = $2 AND deleted_at IS NULL`,
      [id, userId],
    );
    return res.rows[0] ? mapFile(res.rows[0]) : null;
  },

  async findById(id: string): Promise<FileRecord | null> {
    const res = await query<FileRow>(
      `SELECT * FROM files WHERE id = $1 AND deleted_at IS NULL`,
      [id],
    );
    return res.rows[0] ? mapFile(res.rows[0]) : null;
  },
};
