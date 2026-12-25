import { describe, expect, test } from "vitest";
import { createPoller, delayAfter, delayOnVisible } from "../../src/web/poller";

interface Request {
  signal: AbortSignal;
  resolve: (value: string) => void;
  reject: (error: unknown) => void;
}

interface Timer {
  at: number;
  callback: () => void;
}

const flush = () => new Promise<void>((resolve) => setImmediate(resolve));

function harness(
  intervalMs: number,
  { hidden = false, timeoutMs }: { hidden?: boolean; timeoutMs?: number } = {},
) {
  const env = {
    clock: 0,
    hidden,
    timers: [] as Timer[],
    requests: [] as Request[],
    timeouts: [] as { ms: number; controller: AbortController }[],
    data: [] as { data: string; receivedAt: number }[],
    errors: [] as unknown[],
  };
  const poller = createPoller<string>(
    intervalMs,
    {
      fetch: (signal) =>
        new Promise<string>((resolve, reject) => {
          env.requests.push({ signal, resolve, reject });
        }),
      onData: (data, receivedAt) => env.data.push({ data, receivedAt }),
      onError: (error) => env.errors.push(error),
      now: () => env.clock,
      isHidden: () => env.hidden,
      setTimer: (callback, ms) => {
        const timer = { at: env.clock + ms, callback };
        env.timers.push(timer);
        return () => {
          env.timers = env.timers.filter((t) => t !== timer);
        };
      },
      timeout: (ms) => {
        const controller = new AbortController();
        env.timeouts.push({ ms, controller });
        return controller.signal;
      },
    },
    timeoutMs,
  );

  const advance = async (ms: number) => {
    const target = env.clock + ms;
    for (;;) {
      const due = env.timers.filter((t) => t.at <= target).sort((a, b) => a.at - b.at)[0];
      if (!due) break;
      env.timers = env.timers.filter((t) => t !== due);
      env.clock = due.at;
      due.callback();
      await flush();
    }
    env.clock = target;
  };

  const settle = async (index: number, outcome: { ok: string } | { fail: unknown }) => {
    const request = env.requests[index];
    if (!request) throw new Error(`no request ${index}`);
    if ("ok" in outcome) request.resolve(outcome.ok);
    else request.reject(outcome.fail);
    await flush();
  };

  const setHidden = (value: boolean) => {
    env.hidden = value;
    poller.visibilityChanged();
  };

  return { env, poller, advance, settle, setHidden };
}

describe("delayAfter", () => {
  test("waits the full interval after a success", () => {
    expect(delayAfter(300_000, false)).toBe(300_000);
  });

  test("retries a failure after at most 10 s", () => {
    expect(delayAfter(300_000, true)).toBe(10_000);
    expect(delayAfter(3000, true)).toBe(3000);
  });
});

describe("delayOnVisible", () => {
  test("is zero when nothing has loaded yet", () => {
    expect(delayOnVisible(1000, null, 5000)).toBe(0);
  });

  test("is the remaining interval when the data is fresh", () => {
    expect(delayOnVisible(1000, 5000, 5200)).toBe(800);
  });

  test("is zero once the data is older than the interval", () => {
    expect(delayOnVisible(1000, 5000, 7000)).toBe(0);
  });
});

describe("createPoller", () => {
  test("fetches on start and again one interval after a success", async () => {
    const { env, poller, advance, settle } = harness(1000);
    poller.start();
    expect(env.requests).toHaveLength(1);
    env.clock = 40;
    await settle(0, { ok: "a" });
    expect(env.data).toEqual([{ data: "a", receivedAt: 40 }]);
    expect(env.timers.map((t) => t.at)).toEqual([1040]);
    await advance(1000);
    expect(env.requests).toHaveLength(2);
  });

  test("does not fetch on start while hidden", () => {
    const { env, poller } = harness(1000, { hidden: true });
    poller.start();
    expect(env.requests).toEqual([]);
  });

  test("gives each request a signal that aborts on the 20 s timeout", () => {
    const { env, poller } = harness(1000);
    poller.start();
    expect(env.timeouts.map((t) => t.ms)).toEqual([20_000]);
    env.timeouts[0]?.controller.abort();
    expect(env.requests[0]?.signal.aborted).toBe(true);
  });

  test("reports a failure and retries after 10 s", async () => {
    const { env, poller, advance, settle } = harness(300_000);
    poller.start();
    const failure = new Error("down");
    await settle(0, { fail: failure });
    expect(env.errors).toEqual([failure]);
    expect(env.timers.map((t) => t.at)).toEqual([10_000]);
    await advance(10_000);
    expect(env.requests).toHaveLength(2);
  });

  test("refresh fetches at once, drops the request under way and restarts the interval", async () => {
    const { env, poller, advance, settle } = harness(1000);
    poller.start();
    poller.refresh();
    expect(env.requests).toHaveLength(2);
    expect(env.requests[0]?.signal.aborted).toBe(true);
    await settle(0, { ok: "old" });
    await settle(1, { ok: "new" });
    expect(env.data.map(({ data }) => data)).toEqual(["new"]);
    await advance(1000);
    expect(env.requests).toHaveLength(3);
    poller.stop();
    poller.refresh();
    expect(env.requests).toHaveLength(3);
  });

  test("a new run aborts the previous request", () => {
    const { env, poller, setHidden } = harness(1000);
    poller.start();
    setHidden(true);
    setHidden(false);
    expect(env.requests.map((r) => r.signal.aborted)).toEqual([true, false]);
  });

  test("ignores a response from a superseded request", async () => {
    const { env, poller, settle, setHidden } = harness(1000);
    poller.start();
    setHidden(true);
    setHidden(false);
    await settle(1, { ok: "second" });
    await settle(0, { ok: "first" });
    expect(env.data.map((d) => d.data)).toEqual(["second"]);
    expect(env.timers).toHaveLength(1);
  });

  test("ignores a failure from a superseded request", async () => {
    const { env, poller, settle, setHidden } = harness(1000);
    poller.start();
    setHidden(true);
    setHidden(false);
    await settle(1, { ok: "second" });
    await settle(0, { fail: new Error("late") });
    expect(env.errors).toEqual([]);
    expect(env.data.map((d) => d.data)).toEqual(["second"]);
  });

  test("hiding cancels the pending poll", async () => {
    const { env, poller, settle, setHidden } = harness(1000);
    poller.start();
    await settle(0, { ok: "a" });
    setHidden(true);
    expect(env.timers).toEqual([]);
  });

  test("a response that arrives while hidden schedules nothing", async () => {
    const { env, poller, settle, setHidden } = harness(1000);
    poller.start();
    setHidden(true);
    await settle(0, { ok: "a" });
    expect(env.data.map((d) => d.data)).toEqual(["a"]);
    expect(env.timers).toEqual([]);
  });

  test("showing fresh data waits out the rest of the interval", async () => {
    const { env, poller, settle, setHidden } = harness(1000);
    poller.start();
    await settle(0, { ok: "a" });
    setHidden(true);
    env.clock = 300;
    setHidden(false);
    expect(env.requests).toHaveLength(1);
    expect(env.timers.map((t) => t.at)).toEqual([1000]);
  });

  test("showing stale data fetches at once", async () => {
    const { env, poller, settle, setHidden } = harness(1000);
    poller.start();
    await settle(0, { ok: "a" });
    setHidden(true);
    env.clock = 5000;
    setHidden(false);
    expect(env.requests).toHaveLength(2);
  });

  test("stop aborts the request, cancels the timer and reports nothing afterwards", async () => {
    const { env, poller, settle } = harness(1000);
    poller.start();
    poller.stop();
    expect(env.requests[0]?.signal.aborted).toBe(true);
    await settle(0, { ok: "late" });
    expect(env.data).toEqual([]);
    expect(env.timers).toEqual([]);
  });

  test("stop after a scheduled poll cancels it", async () => {
    const { env, poller, advance, settle } = harness(1000);
    poller.start();
    await settle(0, { ok: "a" });
    poller.stop();
    await advance(5000);
    expect(env.requests).toHaveLength(1);
  });
});

test("a slower source can extend its request deadline", () => {
  const { poller, env } = harness(30_000, { timeoutMs: 45_000 });
  poller.start();
  expect(env.timeouts[0]?.ms).toBe(45_000);
  poller.stop();
});
