import { useCallback, useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';

/** Keeps list state (page, search, filters, sorting) in the URL query
 * string so views are shareable and back/forward works. */
export function useUrlQueryState(defaults: Record<string, string> = {}) {
  const [searchParams, setSearchParams] = useSearchParams();

  const values = useMemo(() => {
    const out: Record<string, string> = { ...defaults };
    searchParams.forEach((value, key) => {
      if (value) out[key] = value;
    });
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams]);

  const setValues = useCallback(
    (updates: Record<string, string | number | undefined | null>, options: { resetPageKeys?: string[] } = {}) => {
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          const resetPage = options.resetPageKeys?.some((key) => key in updates) ?? false;
          for (const [key, value] of Object.entries(updates)) {
            if (value === undefined || value === null || value === '') next.delete(key);
            else next.set(key, String(value));
          }
          if (resetPage && !('page' in updates)) next.delete('page');
          return next;
        },
        { replace: true },
      );
    },
    [setSearchParams],
  );

  return { values, setValues };
}
