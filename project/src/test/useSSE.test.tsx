import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useSSE } from '@/hooks/useSSE';

class MockEventSource {
  static instances: MockEventSource[] = [];
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  static readonly CLOSED = 2;

  url: string;
  withCredentials: boolean;
  readyState = 0;
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: string }) => void) | null = null;
  onerror: (() => void) | null = null;
  listeners = new Map<string, ((event: unknown) => void)[]>();

  constructor(url: string, options?: { withCredentials?: boolean }) {
    this.url = url;
    this.withCredentials = options?.withCredentials ?? false;
    MockEventSource.instances.push(this);
  }

  close(): void {
    this.readyState = 2;
  }

  open(): void {
    this.readyState = 1;
    this.onopen?.();
  }

  emit(data: unknown): void {
    this.onmessage?.({ data: JSON.stringify(data) });
  }

  emitNamed(type: string): void {
    this.listeners.get(type)?.forEach((fn) => fn({}));
  }

  fail(): void {
    this.onerror?.();
  }

  addEventListener(type: string, fn: (event: unknown) => void): void {
    const list = this.listeners.get(type) ?? [];
    list.push(fn);
    this.listeners.set(type, list);
  }

  removeEventListener(type: string, fn: (event: unknown) => void): void {
    this.listeners.set(
      type,
      (this.listeners.get(type) ?? []).filter((f) => f !== fn),
    );
  }
}

vi.stubGlobal('EventSource', MockEventSource);

describe('useSSE', () => {
  beforeEach(() => {
    MockEventSource.instances = [];
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('opens a connection with credentials and reports status', () => {
    const { result } = renderHook(() =>
      useSSE({ path: '/analysis/1/events', onEvent: () => {} }),
    );
    const es = MockEventSource.instances[0];
    expect(es.url).toContain('/analysis/1/events');
    expect(es.withCredentials).toBe(true);

    act(() => es.open());
    expect(result.current.status).toBe('open');
  });

  it('parses JSON payloads and forwards them to onEvent', () => {
    const onEvent = vi.fn();
    renderHook(() => useSSE({ path: '/x', onEvent }));

    const es = MockEventSource.instances[0];
    act(() => {
      es.open();
      es.emit({ stage: 'extraction', status: 'running' });
    });
    expect(onEvent).toHaveBeenCalledWith('message', { stage: 'extraction', status: 'running' });
  });

  it('reconnects with backoff after an error and resets on open', () => {
    const { result } = renderHook(() => useSSE({ path: '/x', onEvent: () => {} }));

    act(() => {
      MockEventSource.instances[0].open();
      MockEventSource.instances[0].fail();
    });
    expect(result.current.status).toBe('reconnecting');
    expect(MockEventSource.instances).toHaveLength(1);

    act(() => {
      vi.advanceTimersByTime(2100);
    });
    expect(MockEventSource.instances).toHaveLength(2);
    act(() => MockEventSource.instances[1].open());
    expect(result.current.status).toBe('open');
  });

  it('stops reconnecting after the done event', () => {
    const onDone = vi.fn();
    renderHook(() => useSSE({ path: '/x', onEvent: () => {}, onDone }));

    const es = MockEventSource.instances[0];
    act(() => {
      es.open();
      es.emitNamed('done');
    });
    expect(onDone).toHaveBeenCalled();

    act(() => {
      vi.advanceTimersByTime(60_000);
    });
    expect(MockEventSource.instances).toHaveLength(1);
  });

  it('closes the stream on unmount', () => {
    const { unmount } = renderHook(() => useSSE({ path: '/x', onEvent: () => {} }));
    const es = MockEventSource.instances[0];
    act(() => es.open());
    unmount();
    expect(es.readyState).toBe(MockEventSource.CLOSED);
  });
});
