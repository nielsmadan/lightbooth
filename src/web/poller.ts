const REQUEST_TIMEOUT_MS = 20_000;
const RETRY_MS = 10_000;

export interface PollerDeps<T> {
  fetch: (signal: AbortSignal) => Promise<T>;
  onData: (data: T, receivedAt: number) => void;
  onError: (error: unknown) => void;
  now: () => number;
  isHidden: () => boolean;
  setTimer: (callback: () => void, ms: number) => () => void;
  timeout: (ms: number) => AbortSignal;
}

export interface Poller {
  start(): void;
  visibilityChanged(): void;
  refresh(): void;
  stop(): void;
}

type Outcome<T> = { ok: true; data: T } | { ok: false; error: unknown };

export function delayAfter(intervalMs: number, failed: boolean): number {
  return failed ? Math.min(intervalMs, RETRY_MS) : intervalMs;
}

export function delayOnVisible(intervalMs: number, lastOk: number | null, now: number): number {
  return lastOk === null ? 0 : Math.max(0, intervalMs - (now - lastOk));
}

function attempt<T>(call: () => Promise<T>): Promise<Outcome<T>> {
  return new Promise<T>((resolve) => resolve(call())).then(
    (data) => ({ ok: true, data }),
    (error: unknown) => ({ ok: false, error }),
  );
}

export function createPoller<T>(
  intervalMs: number,
  deps: PollerDeps<T>,
  timeoutMs = REQUEST_TIMEOUT_MS,
): Poller {
  let started = 0;
  let lastOk: number | null = null;
  let stopped = false;
  let controller: AbortController | undefined;
  let cancelTimer = () => {};

  const schedule = (delay: number) => {
    cancelTimer();
    cancelTimer = deps.isHidden() ? () => {} : deps.setTimer(run, delay);
  };

  async function run() {
    cancelTimer();
    const id = ++started;
    controller?.abort();
    const own = new AbortController();
    controller = own;
    const signal = AbortSignal.any([own.signal, deps.timeout(timeoutMs)]);
    const outcome = await attempt(() => deps.fetch(signal));
    if (stopped || id !== started) return;
    if (outcome.ok) {
      lastOk = deps.now();
      deps.onData(outcome.data, lastOk);
    } else {
      deps.onError(outcome.error);
    }
    schedule(delayAfter(intervalMs, !outcome.ok));
  }

  return {
    start() {
      if (!deps.isHidden()) void run();
    },
    visibilityChanged() {
      if (deps.isHidden()) {
        cancelTimer();
        return;
      }
      const delay = delayOnVisible(intervalMs, lastOk, deps.now());
      if (delay === 0) void run();
      else schedule(delay);
    },
    refresh() {
      if (!stopped) void run();
    },
    stop() {
      stopped = true;
      controller?.abort();
      cancelTimer();
    },
  };
}
