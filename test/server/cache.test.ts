import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import {
  type CacheResult,
  recencySet,
  refreshingCache,
  versionedCache,
} from "../../src/server/cache";

function setup(loads: (() => Promise<string>)[]) {
  const clock = { t: 1_000 };
  let calls = 0;
  const { get, invalidate } = refreshingCache({
    ttlMs: 100,
    failureTtlMs: 50,
    revalidateWaitMs: 20,
    now: () => clock.t,
    load: () => {
      const load = loads[Math.min(calls, loads.length - 1)];
      calls += 1;
      if (!load) throw new Error("no load configured");
      return load();
    },
  });
  return { get, invalidate, clock, calls: () => calls };
}

const value = (v: string) => () => Promise.resolve(v);
const failure = (message: string) => () => Promise.reject(new Error(message));

function deferred<T>() {
  let resolve: (v: T) => void = () => {};
  let reject: (e: Error) => void = () => {};
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

const unhandled: unknown[] = [];
const onUnhandled = (reason: unknown) => unhandled.push(reason);
beforeEach(() => {
  unhandled.length = 0;
  process.on("unhandledRejection", onUnhandled);
});
afterEach(async () => {
  vi.useRealTimers();
  await flush();
  process.off("unhandledRejection", onUnhandled);
  expect(unhandled).toEqual([]);
});

describe("refreshingCache", () => {
  test("serves within the TTL without reloading", async () => {
    const c = setup([value("a"), value("b")]);
    await c.get();
    c.clock.t += 99;
    expect(await c.get()).toEqual({ ok: true, value: "a", loadedAt: 1_000, staleError: null });
    expect(c.calls()).toBe(1);
  });

  test("concurrent callers share one in-flight load", async () => {
    const pending = deferred<string>();
    const c = setup([() => pending.promise]);
    const first = c.get();
    const second = c.get();
    pending.resolve("shared");
    expect(await first).toEqual(await second);
    expect(await first).toMatchObject({ value: "shared" });
    expect(c.calls()).toBe(1);
  });

  test("concurrent callers share a failing load, and the next call after failureTtlMs retries", async () => {
    const pending = deferred<string>();
    const c = setup([() => pending.promise, value("later")]);
    const first = c.get();
    const second = c.get();
    pending.reject(new Error("shared"));
    expect(await first).toEqual({ ok: false, error: new Error("shared"), loadedAt: 1_000 });
    expect(await second).toEqual(await first);
    expect(c.calls()).toBe(1);
    c.clock.t += 50;
    expect(await c.get()).toMatchObject({ ok: true, value: "later" });
    expect(c.calls()).toBe(2);
  });

  test("a failure without a prior value is ok: false", async () => {
    const c = setup([failure("boom")]);
    expect(await c.get()).toEqual({ ok: false, error: new Error("boom"), loadedAt: 1_000 });
  });

  test("a failure is not retried within failureTtlMs, then is", async () => {
    const c = setup([failure("boom"), value("later")]);
    await c.get();
    c.clock.t += 49;
    expect(await c.get()).toMatchObject({ ok: false, loadedAt: 1_000 });
    expect(c.calls()).toBe(1);
    c.clock.t += 1;
    expect(await c.get()).toMatchObject({ ok: true, value: "later" });
    expect(c.calls()).toBe(2);
  });

  test("a load that throws synchronously is caught", async () => {
    const c = setup([
      () => {
        throw new Error("sync");
      },
    ]);
    expect(await c.get()).toMatchObject({ ok: false, error: new Error("sync") });
  });

  test("the first load is awaited", async () => {
    const c = setup([value("a")]);
    expect(await c.get()).toEqual({ ok: true, value: "a", loadedAt: 1_000, staleError: null });
  });

  test("an expired read returns the refresh's value when it settles within the wait budget", async () => {
    const next = deferred<string>();
    const c = setup([value("a"), () => next.promise]);
    await c.get();
    c.clock.t += 100;
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const read = c.get();
    await vi.advanceTimersByTimeAsync(19);
    next.resolve("b");
    expect(await read).toEqual({ ok: true, value: "b", loadedAt: 1_100, staleError: null });
    expect(c.calls()).toBe(2);
  });

  test("an expired read whose refresh outlasts the wait budget gets the old value while the refresh goes on", async () => {
    const next = deferred<string>();
    const c = setup([value("a"), () => next.promise]);
    await c.get();
    c.clock.t += 100;
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const read = c.get();
    await vi.advanceTimersByTimeAsync(20);
    expect(await read).toEqual({ ok: true, value: "a", loadedAt: 1_000, staleError: null });
    next.resolve("b");
    await vi.advanceTimersByTimeAsync(0);
    expect(await c.get()).toEqual({ ok: true, value: "b", loadedAt: 1_100, staleError: null });
    expect(c.calls()).toBe(2);
  });

  test("expired reads during a slow refresh share that one refresh", async () => {
    const next = deferred<string>();
    const c = setup([value("a"), () => next.promise]);
    await c.get();
    c.clock.t += 100;
    const reads = await Promise.all([c.get(), c.get()]);
    c.clock.t += 10;
    reads.push(await c.get());
    expect(reads.map((r) => r.ok && r.value)).toEqual(["a", "a", "a"]);
    expect(c.calls()).toBe(2);
    next.resolve("b");
  });

  test("changes during a load share the one reload queued behind it", async () => {
    const running = deferred<string>();
    const c = setup([() => running.promise, value("b"), value("c")]);
    const reads = [c.get()];
    c.invalidate();
    reads.push(c.get());
    c.invalidate();
    reads.push(c.get());
    running.resolve("a");
    const values = (await Promise.all(reads)).map((read) => read.ok && read.value);
    expect(values).toEqual(["a", "b", "b"]);
    expect(c.calls()).toBe(2);
  });

  test("a refresh that fails within the wait budget returns the last good value, marked stale", async () => {
    const c = setup([value("a"), failure("boom"), value("b")]);
    await c.get();
    c.clock.t += 100;
    const stale = { ok: true, value: "a", loadedAt: 1_000, staleError: new Error("boom") };
    expect(await c.get()).toEqual(stale);
    c.clock.t += 49;
    expect(await c.get()).toEqual(stale);
    expect(c.calls()).toBe(2);
  });

  test("after failureTtlMs a slow retry serves the stale value until it settles", async () => {
    const retry = deferred<string>();
    const c = setup([value("a"), failure("boom"), () => retry.promise]);
    await c.get();
    c.clock.t += 100;
    await c.get();
    c.clock.t += 50;
    expect(await c.get()).toMatchObject({ ok: true, value: "a", staleError: new Error("boom") });
    expect(c.calls()).toBe(3);
    retry.resolve("b");
    await flush();
    expect(await c.get()).toEqual({ ok: true, value: "b", loadedAt: 1_150, staleError: null });
  });

  test("a refresh that throws synchronously is caught and marks the value stale", async () => {
    const c = setup([
      value("a"),
      () => {
        throw new Error("sync");
      },
    ]);
    await c.get();
    c.clock.t += 100;
    expect(await c.get()).toMatchObject({ ok: true, value: "a", staleError: new Error("sync") });
  });

  test("a failed reload after invalidate clears outdated so later slow reads serve the previous value", async () => {
    const slow = deferred<string>();
    const c = setup([value("a"), failure("boom"), () => slow.promise]);
    await c.get();
    c.invalidate();
    expect(await c.get()).toEqual({
      ok: true,
      value: "a",
      loadedAt: 1_000,
      staleError: new Error("boom"),
    });
    c.clock.t += 50;
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const read = c.get();
    await vi.advanceTimersByTimeAsync(20);
    expect(await read).toEqual({
      ok: true,
      value: "a",
      loadedAt: 1_000,
      staleError: new Error("boom"),
    });
    expect(c.calls()).toBe(3);
    slow.resolve("b");
    await vi.advanceTimersByTimeAsync(0);
    expect(await c.get()).toEqual({ ok: true, value: "b", loadedAt: 1_050, staleError: null });
  });
});

function versioned(loads: Record<string, (() => Promise<string>)[]>) {
  const clock = { t: 1_000 };
  const calls: string[] = [];
  const observed: { key: string; observer: number; result: CacheResult<string> }[] = [];
  let observers = 0;
  const cache = versionedCache<string>({
    ttlMs: 300,
    failureTtlMs: 50,
    revalidateWaitMs: 20,
    now: () => clock.t,
    load: (key) => {
      const list = loads[key] ?? [];
      const load = list[Math.min(calls.filter((k) => k === key).length, list.length - 1)];
      calls.push(key);
      if (!load) throw new Error(`no load configured for ${key}`);
      return load();
    },
    observer: (key) => {
      observers += 1;
      const observer = observers;
      return (result) => observed.push({ key, observer, result });
    },
  });
  return { cache, clock, calls, observed };
}

describe("versionedCache", () => {
  test("the same version within the TTL is served without reloading", async () => {
    const c = versioned({ k: [value("a"), value("b")] });
    await c.cache.get("k", 1);
    c.clock.t += 299;
    expect(await c.cache.get("k", 1)).toMatchObject({ ok: true, value: "a" });
    expect(c.calls).toEqual(["k"]);
  });

  test("a new version reloads and waits for the new value", async () => {
    const c = versioned({ k: [value("a"), value("b")] });
    await c.cache.get("k", 1);
    c.clock.t += 10;
    expect(await c.cache.get("k", 2)).toEqual({
      ok: true,
      value: "b",
      loadedAt: 1_010,
      staleError: null,
    });
    expect(c.calls).toEqual(["k", "k"]);
  });

  test("a new version reloads even within the failure TTL of the old one", async () => {
    const c = versioned({ k: [value("a"), failure("boom"), value("c")] });
    await c.cache.get("k", 1);
    c.clock.t += 300;
    expect(await c.cache.get("k", 1)).toMatchObject({ staleError: new Error("boom") });
    c.clock.t += 10;
    expect(await c.cache.get("k", 2)).toMatchObject({ ok: true, value: "c", staleError: null });
  });

  test("a failed reload for a new version serves the last good value marked stale", async () => {
    const c = versioned({ k: [value("a"), failure("locked")] });
    await c.cache.get("k", 1);
    c.clock.t += 10;
    expect(await c.cache.get("k", 2)).toEqual({
      ok: true,
      value: "a",
      loadedAt: 1_000,
      staleError: new Error("locked"),
    });
  });

  test("the failure of a new version is cached for failureTtlMs, then retried", async () => {
    const c = versioned({ k: [value("a"), failure("locked"), value("b")] });
    await c.cache.get("k", 1);
    await c.cache.get("k", 2);
    c.clock.t += 49;
    expect(await c.cache.get("k", 2)).toMatchObject({
      value: "a",
      staleError: new Error("locked"),
    });
    c.clock.t += 1;
    expect(await c.cache.get("k", 2)).toMatchObject({ value: "b", staleError: null });
    expect(c.calls).toEqual(["k", "k", "k"]);
  });

  test("an unchanged version past the TTL is refreshed within the wait budget", async () => {
    const c = versioned({ k: [value("a"), value("b")] });
    await c.cache.get("k", 1);
    c.clock.t += 300;
    expect(await c.cache.get("k", 1)).toMatchObject({ ok: true, value: "b" });
    expect(c.calls).toEqual(["k", "k"]);
  });

  test("a version change during a load waits for a reload chained after it", async () => {
    const first = deferred<string>();
    const c = versioned({ k: [() => first.promise, value("new")] });
    const pending = c.cache.get("k", 1);
    const changed = c.cache.get("k", 2);
    first.resolve("old");
    expect([await pending, await changed]).toMatchObject([{ value: "old" }, { value: "new" }]);
    expect(c.calls).toEqual(["k", "k"]);
  });

  test("a failed load for the old version does not hold back the new version", async () => {
    const first = deferred<string>();
    const second = deferred<string>();
    const c = versioned({ k: [() => first.promise, () => second.promise] });
    const pending = c.cache.get("k", 1);
    const changed = c.cache.get("k", 2);
    first.reject(new Error("old"));
    expect(await pending).toMatchObject({ ok: false, error: new Error("old") });
    const later = c.cache.get("k", 2);
    second.resolve("new");
    expect([await changed, await later]).toMatchObject([{ value: "new" }, { value: "new" }]);
    expect(c.calls).toEqual(["k", "k"]);
  });

  test("keys are cached independently", async () => {
    const c = versioned({ a: [value("a1")], b: [value("b1")] });
    expect([await c.cache.get("a", 1), await c.cache.get("b", 1)]).toMatchObject([
      { value: "a1" },
      { value: "b1" },
    ]);
    await c.cache.get("a", 1);
    expect(c.calls).toEqual(["a", "b"]);
  });

  test("retain drops the keys it does not name, so they load afresh", async () => {
    const c = versioned({ a: [value("a1"), value("a2")], b: [value("b1"), value("b2")] });
    await c.cache.get("a", 1);
    await c.cache.get("b", 1);
    c.cache.retain(["b"]);
    expect(await c.cache.get("a", 1)).toMatchObject({ value: "a2" });
    expect(await c.cache.get("b", 1)).toMatchObject({ value: "b1" });
    expect(c.calls).toEqual(["a", "b", "a"]);
  });

  test("each key keeps one observer across versions that sees every result", async () => {
    const c = versioned({ k: [value("a"), failure("boom")] });
    await c.cache.get("k", 1);
    await c.cache.get("k", 2);
    expect(c.observed).toEqual([
      {
        key: "k",
        observer: 1,
        result: { ok: true, value: "a", loadedAt: 1_000, staleError: null },
      },
      {
        key: "k",
        observer: 1,
        result: { ok: true, value: "a", loadedAt: 1_000, staleError: new Error("boom") },
      },
    ]);
  });

  test("a key dropped by retain gets a new observer", async () => {
    const c = versioned({ k: [value("a")] });
    await c.cache.get("k", 1);
    c.cache.retain([]);
    await c.cache.get("k", 1);
    expect(c.observed.map((o) => o.observer)).toEqual([1, 2]);
  });
});

describe("recencySet", () => {
  test("keeps the most recently touched keys up to its limit, oldest first", () => {
    const set = recencySet(3);
    for (const key of ["a", "b", "c", "a", "d"]) set.touch(key);
    expect(set.keys()).toEqual(["c", "a", "d"]);
    expect(set.has("b")).toBe(false);
    expect(set.has("a")).toBe(true);
  });
});
