import { useEffect, useRef, useState } from 'react';
import { env } from '@/config/env';

export type SseStatus = 'connecting' | 'open' | 'reconnecting' | 'closed' | 'error';

interface UseSseOptions {
  /** API path, e.g. `/analysis/123/events`; resolved against the API base. */
  path: string;
  onEvent: (type: string, data: unknown) => void;
  enabled?: boolean;
  /** Called when the server reports completion; stops reconnecting. */
  onDone?: () => void;
}

interface SseState {
  status: SseStatus;
  error: string | null;
}

const TERMINAL_SIGNAL = '__sse_done__';

/** EventSource wrapper with timeout detection, capped exponential backoff
 * and cleanup on unmount. Never fabricates progress — consumers render
 * only what the server actually sent. */
export function useSSE({ path, onEvent, enabled = true, onDone }: UseSseOptions): SseState {
  const [state, setState] = useState<SseState>({ status: 'connecting', error: null });
  const attemptRef = useRef(0);
  const timerRef = useRef<number | null>(null);
  const watchdogRef = useRef<number | null>(null);
  const sourceRef = useRef<EventSource | null>(null);
  const doneRef = useRef(false);
  const onEventRef = useRef(onEvent);
  onEventRef.current = onEvent;
  const onDoneRef = useRef(onDone);
  onDoneRef.current = onDone;

  useEffect(() => {
    if (!enabled || doneRef.current) return;

    let cancelled = false;

    const clearWatchdog = () => {
      if (watchdogRef.current !== null) {
        window.clearTimeout(watchdogRef.current);
        watchdogRef.current = null;
      }
    };

    const armWatchdog = (es: EventSource) => {
      clearWatchdog();
      watchdogRef.current = window.setTimeout(() => {
        // No event within the window: treat the stream as stalled.
        es.close();
        setState((s) => ({ ...s, status: 'reconnecting', error: 'Connection stalled — retrying…' }));
        scheduleReconnect();
      }, env.sseEventTimeoutMs);
    };

    const scheduleReconnect = () => {
      if (cancelled || doneRef.current) return;
      const delay = Math.min(
        env.sseReconnectBaseMs * 2 ** Math.min(attemptRef.current, 5),
        env.sseReconnectMaxMs,
      );
      attemptRef.current += 1;
      timerRef.current = window.setTimeout(connect, delay);
    };

    const connect = () => {
      if (cancelled || doneRef.current) return;
      setState((s) => ({
        status: attemptRef.current === 0 ? 'connecting' : 'reconnecting',
        error: s.error,
      }));

      const url = `${env.apiBaseUrl}${env.apiPrefix}${path}`;
      const es = new EventSource(url, { withCredentials: true });
      sourceRef.current = es;

      es.onopen = () => {
        attemptRef.current = 0;
        setState({ status: 'open', error: null });
        armWatchdog(es);
      };

      es.onmessage = (event: MessageEvent<string>) => {
        armWatchdog(es);
        try {
          const parsed: unknown = JSON.parse(event.data);
          onEventRef.current('message', parsed);
        } catch {
          onEventRef.current('message', event.data);
        }
      };

      es.addEventListener('done', () => {
        doneRef.current = true;
        clearWatchdog();
        es.close();
        setState({ status: 'closed', error: null });
        onEventRef.current('done', null);
        onDoneRef.current?.();
      });

      es.onerror = () => {
        clearWatchdog();
        es.close();
        if (cancelled || doneRef.current) return;
        // EventSource auto-reconnects internally, but we own the loop so the
        // backoff stays bounded and the status is visible to the user.
        setState((s) => ({ ...s, status: 'reconnecting', error: 'Connection lost — retrying…' }));
        scheduleReconnect();
      };
    };

    connect();

    return () => {
      cancelled = true;
      clearWatchdog();
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
      sourceRef.current?.close();
      sourceRef.current = null;
    };
     
  }, [path, enabled]);
  return state;
}

export { TERMINAL_SIGNAL };
