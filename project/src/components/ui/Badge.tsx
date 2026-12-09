import type { ReactNode } from 'react';

export type BadgeTone = 'neutral' | 'success' | 'warning' | 'error' | 'info' | 'accent';

const TONE_CLASSES: Record<BadgeTone, string> = {
  neutral: 'bg-forest-800 text-ink-muted ring-forest-600',
  success: 'bg-success-dim text-success ring-success/30',
  warning: 'bg-warning-dim text-warning ring-warning/30',
  error: 'bg-error-dim text-error ring-error/30',
  info: 'bg-info-dim text-info ring-info/30',
  accent: 'bg-lilac-300/10 text-lilac-300 ring-lilac-300/30',
};

/** Renders a server-provided status label as plain text (never HTML). */
export function Badge({ tone = 'neutral', children }: { tone?: BadgeTone; children: ReactNode }) {
  return (
    <span
      className={`inline-flex items-center rounded-md px-2 py-0.5 text-xs font-medium uppercase tracking-wide ring-1 ${TONE_CLASSES[tone]}`}
    >
      {children}
    </span>
  );
}

const STATUS_TONES: Record<string, BadgeTone> = {
  COMPLETED: 'success',
  FAILED: 'error',
  PROCESSING: 'info',
  QUEUED: 'warning',
  PENDING: 'warning',
  CANCELED: 'neutral',
  CANCELLED: 'neutral',
};

export function statusTone(status: string): BadgeTone {
  return STATUS_TONES[status.toUpperCase()] ?? 'neutral';
}

export function StatusBadge({ status }: { status: string }) {
  return <Badge tone={statusTone(status)}>{status}</Badge>;
}
