import type { ReactNode } from 'react';
import { ArrowDown, ArrowUp, ArrowUpDown } from 'lucide-react';

export interface Column<T> {
  key: string;
  header: string;
  render: (row: T) => ReactNode;
  sortable?: boolean;
  align?: 'left' | 'right';
}

interface DataTableProps<T> {
  columns: Column<T>[];
  rows: T[];
  rowKey: (row: T) => string;
  sortBy?: string;
  sortDir?: 'asc' | 'desc';
  onSort?: (key: string) => void;
  onRowClick?: (row: T) => void;
  emptyState: ReactNode;
  loading: boolean;
  skeleton: ReactNode;
}

export function DataTable<T>({
  columns,
  rows,
  rowKey,
  sortBy,
  sortDir,
  onSort,
  onRowClick,
  emptyState,
  loading,
  skeleton,
}: DataTableProps<T>) {
  if (loading) return <>{skeleton}</>;
  if (rows.length === 0) return <>{emptyState}</>;

  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-sm">
        <thead>
          <tr className="border-b border-forest-700/60">
            {columns.map((col) => {
              const active = sortBy === col.key;
              const SortIcon = !active ? ArrowUpDown : sortDir === 'asc' ? ArrowUp : ArrowDown;
              return (
                <th key={col.key} scope="col" className={`px-6 py-3 text-2xs font-semibold uppercase tracking-wider text-ink-faint ${col.align === 'right' ? 'text-right' : ''}`}>
                  {col.sortable && onSort ? (
                    <button
                      type="button"
                      onClick={() => onSort(col.key)}
                      aria-label={`Sort by ${col.header}`}
                      className={`inline-flex items-center gap-1 rounded transition-colors hover:text-ink ${active ? 'text-lilac-300' : ''}`}
                    >
                      {col.header}
                      <SortIcon className="h-3.5 w-3.5" aria-hidden />
                    </button>
                  ) : (
                    col.header
                  )}
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr
              key={rowKey(row)}
              onClick={onRowClick ? () => onRowClick(row) : undefined}
              tabIndex={onRowClick ? 0 : undefined}
              onKeyDown={
                onRowClick
                  ? (e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        onRowClick(row);
                      }
                    }
                  : undefined
              }
              className={`border-b border-forest-800/60 last:border-0 transition-colors duration-150 ${
                onRowClick ? 'cursor-pointer hover:bg-forest-800/40' : ''
              }`}
            >
              {columns.map((col) => (
                <td key={col.key} className={`px-6 py-4 text-ink ${col.align === 'right' ? 'text-right' : ''}`}>
                  {col.render(row)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
