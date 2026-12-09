import { Link } from 'react-router-dom';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import type { Pagination } from '@/types/api';

interface PaginationControlsProps {
  pagination: Pagination | null;
  onPageChange: (page: number) => void;
}

export function PaginationControls({ pagination, onPageChange }: PaginationControlsProps) {
  if (!pagination || pagination.totalPages <= 1) return null;

  const { page, totalPages } = pagination;
  const pages = pageWindow(page, totalPages);

  return (
    <nav aria-label="Pagination" className="flex items-center justify-between border-t border-forest-700/60 px-6 py-4">
      <p className="text-xs text-ink-muted">
        Page {page} of {totalPages} — {pagination.total} total
      </p>
      <div className="flex items-center gap-1">
        <PageButton
          label="Previous page"
          disabled={page <= 1}
          onClick={() => onPageChange(page - 1)}
        >
          <ChevronLeft className="h-4 w-4" aria-hidden />
        </PageButton>
        {pages.map((p, idx) =>
          p === '…' ? (
            <span key={`gap-${idx}`} className="px-1.5 text-xs text-ink-faint" aria-hidden>
              …
            </span>
          ) : (
            <PageButton key={p} label={`Page ${p}`} active={p === page} onClick={() => onPageChange(p)}>
              {p}
            </PageButton>
          ),
        )}
        <PageButton
          label="Next page"
          disabled={page >= totalPages}
          onClick={() => onPageChange(page + 1)}
        >
          <ChevronRight className="h-4 w-4" aria-hidden />
        </PageButton>
      </div>
    </nav>
  );
}

function pageWindow(current: number, total: number): (number | '…')[] {
  if (total <= 7) return Array.from({ length: total }, (_, i) => i + 1);
  const pages: (number | '…')[] = [1];
  if (current > 3) pages.push('…');
  for (let p = Math.max(2, current - 1); p <= Math.min(total - 1, current + 1); p++) pages.push(p);
  if (current < total - 2) pages.push('…');
  pages.push(total);
  return pages;
}

function PageButton({
  children,
  onClick,
  label,
  disabled,
  active,
}: {
  children: React.ReactNode;
  onClick: () => void;
  label: string;
  disabled?: boolean;
  active?: boolean;
}) {
  const base = 'inline-flex h-8 min-w-8 items-center justify-center rounded-md px-2 text-sm transition-colors duration-150';
  const state = active
    ? 'bg-lilac-300 text-forest-950 font-medium'
    : 'text-ink-muted hover:bg-forest-800 hover:text-ink';
  if (disabled) {
    return (
      <button type="button" aria-label={label} disabled className={`${base} text-ink-faint cursor-not-allowed`}>
        {children}
      </button>
    );
  }
  return (
    <Link
      to="?"
      onClick={(e) => {
        e.preventDefault();
        onClick();
      }}
      aria-label={label}
      aria-current={active ? 'page' : undefined}
      className={`${base} ${state}`}
    >
      {children}
    </Link>
  );
}
