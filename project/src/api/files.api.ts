import { client, unwrapData } from '@/api/client';

/** Server-provided upload constraints. Falls back to conservative defaults
 * if the server does not expose a config endpoint; never hardcode these in
 * feature code — always read them via useUploadLimits(). */
export interface UploadLimits {
  maxFileSizeBytes: number;
  allowedMimeTypes: string[];
  allowedExtensions: string[];
}

export const filesApi = {
  uploadLimits: async (signal?: AbortSignal): Promise<UploadLimits> => {
    try {
      return await unwrapData<UploadLimits>(client.get('/files/limits', { signal }));
    } catch {
      return {
        maxFileSizeBytes: 25 * 1024 * 1024,
        allowedMimeTypes: ['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'image/bmp', 'image/tiff'],
        allowedExtensions: ['.png', '.jpg', '.jpeg', '.webp', '.gif', '.bmp', '.tiff'],
      };
    }
  },

  upload: (
    file: File,
    options: {
      onProgress?: (percent: number) => void;
      signal?: AbortSignal;
    } = {},
  ): Promise<{ fileId: string; filename: string; sizeBytes: number }> => {
    const form = new FormData();
    form.append('file', file);
    return unwrapData(
      client.post('/files/upload', form, {
        headers: { 'Content-Type': 'multipart/form-data' },
        signal: options.signal,
        onUploadProgress: (event) => {
          if (!options.onProgress) return;
          const total = event.total ?? 0;
          if (event.lengthComputable && total > 0) {
            options.onProgress(Math.round((event.loaded / total) * 100));
          }
        },
      }),
    );
  },
};
