import { useEffect, useRef, useState } from "react";
import { createPoller } from "./poller";

export interface PollState<T> {
  data: T | null;
  error: unknown;
  receivedAt: number | null;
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
): PollState<T> {
  const [state, setState] = useState<PollState<T>>({ data: null, error: null, receivedAt: null });
  const fetcherRef = useRef(fetcher);
  fetcherRef.current = fetcher;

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
    const onVisibility = () => poller.visibilityChanged();
    document.addEventListener("visibilitychange", onVisibility);
    poller.start();
    return () => {
      poller.stop();
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [intervalMs, timeoutMs]);

  return state;
}
