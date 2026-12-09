import { useState } from 'react';
import { ChevronDown, ChevronRight, CheckCircle2, XCircle, MinusCircle, HelpCircle } from 'lucide-react';
import type { ToolResult } from '@/api/results.api';

const STATUS_ICON: Record<string, React.ReactNode> = {
  completed: <CheckCircle2 className="h-4 w-4 text-success" aria-hidden />,
  failed: <XCircle className="h-4 w-4 text-error" aria-hidden />,
  skipped: <MinusCircle className="h-4 w-4 text-ink-faint" aria-hidden />,
  not_installed: <HelpCircle className="h-4 w-4 text-warning" aria-hidden />,
} as const;

const STATUS_STYLE: Record<string, string> = {
  completed: 'text-success',
  failed: 'text-error',
  skipped: 'text-ink-faint',
  not_installed: 'text-warning',
};

export function ToolResultCard({ tool }: { tool: ToolResult }) {
  const [open, setOpen] = useState(false);
  const hasRaw = typeof tool.rawOutput === 'string' && tool.rawOutput.length > 0;
  const icon = STATUS_ICON[tool.status.toLowerCase()] ?? STATUS_ICON.skipped;

  return (
    <div className="rounded-lg bg-forest-800/40 ring-1 ring-forest-700/50">
      <div className="flex flex-wrap items-center gap-3 px-4 py-3">
        {icon}
        <div className="min-w-0 flex-1">
          <p className="truncate font-mono text-sm text-ink">{tool.tool}</p>
          {tool.summary && <p className="mt-0.5 text-xs text-ink-muted">{tool.summary}</p>}
        </div>
        {typeof tool.durationMs === 'number' && tool.durationMs > 0 && (
          <span className="text-2xs text-ink-faint">{(tool.durationMs / 1000).toFixed(2)}s</span>
        )}
        <span className={`text-2xs font-medium uppercase tracking-wide ${STATUS_STYLE[tool.status.toLowerCase()] ?? 'text-ink-faint'}`}>
          {tool.status}
        </span>
        {hasRaw && (
          <button
            type="button"
            onClick={() => setOpen((v) => !v)}
            aria-expanded={open}
            aria-label={`${open ? 'Hide' : 'Show'} raw output for ${tool.tool}`}
            className="rounded-md p-1 text-ink-faint transition-colors hover:bg-forest-700/60 hover:text-ink"
          >
            {open ? <ChevronDown className="h-4 w-4" aria-hidden /> : <ChevronRight className="h-4 w-4" aria-hidden />}
          </button>
        )}
      </div>

      {tool.findings && tool.findings.length > 0 && (
        <ul className="space-y-1 border-t border-forest-700/50 px-4 py-3">
          {tool.findings.map((finding, i) => (
            <li key={i} className="flex items-start gap-2 text-sm text-ink-muted">
              <span className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-lilac-300" aria-hidden />
              <span className="min-w-0 flex-1 break-words [overflow-wrap:anywhere]">{finding}</span>
            </li>
          ))}
        </ul>
      )}

      {open && hasRaw && (
        <div className="border-t border-forest-700/50 px-4 py-3">
          <pre className="max-h-80 overflow-auto whitespace-pre-wrap break-words rounded-md bg-forest-950 p-3 font-mono text-xs leading-relaxed text-ink-muted">
            {tool.rawOutput}
          </pre>
        </div>
      )}
    </div>
  );
}
