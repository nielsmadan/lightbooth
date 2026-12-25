import { useCallback, useEffect, useRef, useState } from "react";
import { createPoller, type Poller } from "./poller";

export interface PollState<T> {
  data: T | null;
  error: unknown;
  receivedAt: number | null;
}

export interface Poll<T> extends PollState<T> {
  refresh: () => void;
}

const browser = {
  now: () => Date.now(),
  isHidden: () => document.hidden,
  setTimer: (callback: () => void, ms: number) => {
    const timer = setTimeout(callback, ms);
    return () => clearTimeout(timer);
  },
  timeout: (ms: number) => AbortSignal.timeout(ms),
};

export function usePoll<T>(
  fetcher: (signal: AbortSignal) => Promise<T>,
  intervalMs: number,
  timeoutMs?: number,
): Poll<T> {
  const [state, setState] = useState<PollState<T>>({ data: null, error: null, receivedAt: null });
  const fetcherRef = useRef(fetcher);
  fetcherRef.current = fetcher;
  const pollerRef = useRef<Poller>(null);

  useEffect(() => {
    const poller = createPoller<T>(
      intervalMs,
      {
        ...browser,
        fetch: (signal) => fetcherRef.current(signal),
        onData: (data, receivedAt) => setState({ data, error: null, receivedAt }),
        onError: (error) => setState((previous) => ({ ...previous, error })),
      },
      timeoutMs,
    );
    pollerRef.current = poller;
    const onVisibility = () => poller.visibilityChanged();
    document.addEventListener("visibilitychange", onVisibility);
    poller.start();
    return () => {
      poller.stop();
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [intervalMs, timeoutMs]);

  const refresh = useCallback(() => pollerRef.current?.refresh(), []);
  return { ...state, refresh };
}
