import { useRef, useState } from 'react';
import { AlertCircle } from 'lucide-react';
import { filesApi } from '@/api/files.api';
import { useQuery } from '@tanstack/react-query';
import { Button } from '@/components/ui/Button';
import { Card, CardHeader, CardBody } from '@/components/ui/Card';
import { Dropzone } from '@/components/ui/Dropzone';
import { useToast } from '@/context/ToastContext';
import { useNavigate } from 'react-router-dom';
import { analysisApi } from '@/api/analysis.api';
import { formatBytes } from '@/lib/format';
import { ApiError } from '@/api/errors';

type Phase = 'selecting' | 'uploading' | 'starting';

export function UploadPage() {
  const toast = useToast();
  const navigate = useNavigate();
  const abortRef = useRef<AbortController | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [phase, setPhase] = useState<Phase>('selecting');
  const [progress, setProgress] = useState(0);

  const limitsQuery = useQuery({
    queryKey: ['upload-limits'],
    queryFn: ({ signal }) => filesApi.uploadLimits(signal),
    staleTime: Infinity,
  });
  const limits = limitsQuery.data;

  const accept = limits ? limits.allowedExtensions.join(',') : 'image/*';

  const validate = (candidate: File): string | null => {
    if (limits) {
      const mimeOk = limits.allowedMimeTypes.length === 0 || limits.allowedMimeTypes.includes(candidate.type);
      const extOk =
        limits.allowedExtensions.length === 0 ||
        limits.allowedExtensions.some((ext) => candidate.name.toLowerCase().endsWith(ext));
      if (!mimeOk && !extOk) return 'This file type is not supported.';
      if (candidate.size > limits.maxFileSizeBytes) {
        return `File is too large. The limit is ${formatBytes(limits.maxFileSizeBytes)}.`;
      }
    }
    return null;
  };

  const handleFileSelected = (candidate: File) => {
    const problem = validate(candidate);
    if (problem) {
      toast('warning', 'File rejected', problem);
      return;
    }
    setFile(candidate);
    setPreviewUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return URL.createObjectURL(candidate);
    });
  };

  const reset = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setFile(null);
    setPreviewUrl(null);
    setPhase('selecting');
    setProgress(0);
  };

  const startAnalysis = async () => {
    if (!file) return;
    const abort = new AbortController();
    abortRef.current = abort;
    setPhase('uploading');
    setProgress(0);

    try {
      const uploaded = await filesApi.upload(file, {
        signal: abort.signal,
        onProgress: (percent) => setProgress(percent),
      });
      setPhase('starting');
      const { id } = await analysisApi.create(uploaded.fileId);
      navigate(`/analysis/${encodeURIComponent(id)}`, { replace: true });
    } catch (err) {
      if (err instanceof ApiError && err.status === 0 && file) {
        // Distinguish cancel from failure by checking if the request was aborted.
        if (abort.signal.aborted) {
          toast('info', 'Upload canceled', 'The file was not uploaded.');
          reset();
          return;
        }
      }
      const message = err instanceof ApiError ? err.message : 'Upload failed. Please try again.';
      toast('error', 'Upload failed', message);
      setPhase('selecting');
    } finally {
      abortRef.current = null;
    }
  };

  const busy = phase === 'uploading' || phase === 'starting';

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <header>
        <h1 className="text-2xl font-semibold text-ink">New analysis</h1>
        <p className="mt-1 text-sm text-ink-muted">
          Upload an image and the forensic toolset will run against it.
        </p>
      </header>

      <Card>
        <CardHeader
          title="Select an image"
          subtitle={
            limits
              ? `Accepted: ${limits.allowedExtensions.join(', ')} — up to ${formatBytes(limits.maxFileSizeBytes)}`
              : 'Loading accepted formats…'
          }
        />
        <CardBody>
          {!file && (
            <Dropzone
              onFileSelected={handleFileSelected}
              accept={accept}
              disabled={busy}
              hint={limits ? undefined : 'Checking server limits…'}
            />
          )}

          {file && previewUrl && (
            <div className="space-y-5">
              <div className="flex flex-col gap-5 sm:flex-row sm:items-start">
                <img
                  src={previewUrl}
                  alt={`Preview of ${file.name}`}
                  className="h-40 w-40 shrink-0 rounded-lg object-cover ring-1 ring-forest-700"
                />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-ink">{file.name}</p>
                  <p className="mt-1 text-sm text-ink-muted">
                    {formatBytes(file.size)} — {file.type || 'unknown type'}
                  </p>
                  {phase === 'uploading' && (
                    <div
                      className="mt-4"
                      role="progressbar"
                      aria-valuenow={progress}
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-label="Upload progress"
                    >
                      <div className="h-2 overflow-hidden rounded-full bg-forest-800">
                        <div
                          className="h-full rounded-full bg-lilac-300 transition-[width] duration-200"
                          style={{ width: `${progress}%` }}
                        />
                      </div>
                      <p className="mt-1.5 text-xs text-ink-muted">
                        Uploading — {progress}% (real transfer progress from the server)
                      </p>
                    </div>
                  )}
                  {phase === 'starting' && (
                    <p className="mt-4 text-sm text-butter-200" role="status">
                      Upload complete — creating the analysis…
                    </p>
                  )}
                </div>
              </div>

              <div className="flex flex-col gap-3 border-t border-forest-800 pt-5 sm:flex-row sm:justify-end">
                <Button variant="ghost" onClick={reset} disabled={busy}>
                  Choose another file
                </Button>
                {busy ? (
                  <Button variant="danger" onClick={() => abortRef.current?.abort()}>
                    Cancel upload
                  </Button>
                ) : (
                  <Button onClick={startAnalysis}>Start analysis</Button>
                )}
              </div>
            </div>
          )}
        </CardBody>
      </Card>

      <p className="flex items-start gap-2 text-xs text-ink-faint">
        <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
        The server re-validates every upload — the checks here are only for your convenience. Only analyze images you are
        authorized to examine.
      </p>
    </div>
  );
}
