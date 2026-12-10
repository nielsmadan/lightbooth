import { useEffect, useRef, useState } from "react";

export interface PollState<T> {
  data: T | null;
  error: unknown;
  receivedAt: number | null;
}

const REQUEST_TIMEOUT_MS = 20_000;
const RETRY_MS = 10_000;

export function usePoll<T>(
  fetcher: (signal: AbortSignal) => Promise<T>,
  intervalMs: number,
): PollState<T> {
  const [state, setState] = useState<PollState<T>>({ data: null, error: null, receivedAt: null });
  const fetcherRef = useRef(fetcher);
  fetcherRef.current = fetcher;

  useEffect(() => {
    let started = 0;
    let applied = 0;
    let lastOk: number | null = null;
    let failed = false;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    let controller: AbortController | undefined;

    const schedule = (delay = intervalMs) => {
      clearTimeout(timer);
      if (!stopped && !document.hidden) timer = setTimeout(run, delay);
    };

    async function run() {
      clearTimeout(timer);
      const id = ++started;
      controller?.abort();
      const own = new AbortController();
      controller = own;
      try {
        const data = await fetcherRef.current(
          AbortSignal.any([own.signal, AbortSignal.timeout(REQUEST_TIMEOUT_MS)]),
        );
        if (stopped || own.signal.aborted || id < applied) return;
        applied = id;
        lastOk = Date.now();
        failed = false;
        setState({ data, error: null, receivedAt: lastOk });
      } catch (error) {
        if (stopped || own.signal.aborted || id < applied) return;
        applied = id;
        failed = true;
        setState((previous) => ({ ...previous, error }));
      } finally {
        if (id === started) schedule(failed ? Math.min(intervalMs, RETRY_MS) : intervalMs);
      }
    }

    const onVisibility = () => {
      if (document.hidden) {
        clearTimeout(timer);
      } else if (lastOk === null || Date.now() - lastOk >= intervalMs) {
        void run();
      } else {
        schedule(intervalMs - (Date.now() - lastOk));
      }
    };

    document.addEventListener("visibilitychange", onVisibility);
    if (!document.hidden) void run();
    return () => {
      stopped = true;
      controller?.abort();
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [intervalMs]);

  return state;
}
