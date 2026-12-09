import { useCallback, useEffect, useRef, useState } from 'react';
import { UploadCloud } from 'lucide-react';

interface DropzoneProps {
  onFileSelected: (file: File) => void;
  accept: string;
  disabled?: boolean;
  hint?: string;
}

export function Dropzone({ onFileSelected, accept, disabled = false, hint }: DropzoneProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragActive, setDragActive] = useState(false);

  const handleFiles = useCallback(
    (files: FileList | null) => {
      const file = files?.[0];
      if (file) onFileSelected(file);
    },
    [onFileSelected],
  );

  // Prevent the browser's default tab navigation from hijacking a drop.
  useEffect(() => {
    const prevent = (e: DragEvent) => {
      e.preventDefault();
    };
    window.addEventListener('dragover', prevent);
    window.addEventListener('drop', prevent);
    return () => {
      window.removeEventListener('dragover', prevent);
      window.removeEventListener('drop', prevent);
    };
  }, []);

  return (
    <div
      role="button"
      tabIndex={disabled ? -1 : 0}
      aria-label="Upload an image: drag and drop or browse files"
      aria-disabled={disabled}
      onClick={() => !disabled && inputRef.current?.click()}
      onKeyDown={(e) => {
        if (!disabled && (e.key === 'Enter' || e.key === ' ')) {
          e.preventDefault();
          inputRef.current?.click();
        }
      }}
      onDragOver={(e) => {
        e.preventDefault();
        if (!disabled) setDragActive(true);
      }}
      onDragLeave={(e) => {
        e.preventDefault();
        setDragActive(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        setDragActive(false);
        if (!disabled) handleFiles(e.dataTransfer.files);
      }}
      className={`flex flex-col items-center justify-center rounded-xl border-2 border-dashed px-6 py-14 text-center transition-colors duration-150 ${
        dragActive
          ? 'border-lilac-300 bg-lilac-300/10'
          : 'border-forest-600 bg-forest-900/60 hover:border-forest-500'
      } ${disabled ? 'cursor-not-allowed opacity-50' : 'cursor-pointer'}`}
    >
      <input
        ref={inputRef}
        type="file"
        accept={accept}
        className="sr-only"
        aria-hidden
        tabIndex={-1}
        disabled={disabled}
        onChange={(e) => {
          handleFiles(e.target.files);
          e.target.value = '';
        }}
      />
      <div className="rounded-full bg-forest-800 p-4 ring-1 ring-forest-700">
        <UploadCloud className="h-7 w-7 text-lilac-300" aria-hidden />
      </div>
      <p className="mt-4 text-sm font-medium text-ink">
        Drag &amp; drop an image here, or <span className="text-lilac-300 underline underline-offset-2">browse files</span>
      </p>
      {hint && <p className="mt-2 max-w-sm text-xs text-ink-faint">{hint}</p>}
    </div>
  );
}
