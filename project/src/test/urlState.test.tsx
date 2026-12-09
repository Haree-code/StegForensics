import { describe, it, expect } from 'vitest';
import { renderHook, act, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { useUrlQueryState } from '@/hooks/useUrlQueryState';
import { usePageTitle } from '@/hooks/usePageTitle';
import type { ReactNode } from 'react';

function withRouter(initialEntry: string, children: ReactNode) {
  return <MemoryRouter initialEntries={[initialEntry]}>{children}</MemoryRouter>;
}

describe('useUrlQueryState', () => {
  it('exposes defaults and writes updates into the URL', () => {
    const { result } = renderHook(() => useUrlQueryState({ page: '1', status: '' }), {
      wrapper: ({ children }) => withRouter('/history', children),
    });

    expect(result.current.values.page).toBe('1');

    act(() => {
      result.current.setValues({ status: 'FAILED' });
    });
    expect(result.current.values.status).toBe('FAILED');
  });

  it('resets the page when a filter changes', () => {
    const { result } = renderHook(() => useUrlQueryState({ page: '1' }), {
      wrapper: ({ children }) => withRouter('/history?page=4', children),
    });

    expect(result.current.values.page).toBe('4');
    act(() => {
      result.current.setValues({ search: 'x' }, { resetPageKeys: ['search'] });
    });
    expect(result.current.values.page).toBe('1');
    expect(result.current.values.search).toBe('x');
  });

  it('drops empty values from the URL', () => {
    const { result } = renderHook(() => useUrlQueryState({ status: '' }), {
      wrapper: ({ children }) => withRouter('/history?status=FAILED', children),
    });

    expect(result.current.values.status).toBe('FAILED');
    act(() => {
      result.current.setValues({ status: '' });
    });
    expect(result.current.values.status).toBe('');
  });
});

describe('usePageTitle', () => {
  it('sets the document title for the matched route', async () => {
    renderHook(() => <span />, {
      wrapper: ({ children }) => withRouter('/history', <>{children}<TitleProbe /></>),
    });

    function TitleProbe() {
      usePageTitle();
      return null;
    }

    await waitFor(() => {
      expect(document.title).toContain('Analysis history');
      expect(document.title).toContain('StegoForensics');
    });
  });
});
