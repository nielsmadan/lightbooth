import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { refreshingCache } from "../../src/server/cache";

function setup(loads: (() => Promise<string>)[]) {
  const clock = { t: 1_000 };
  let calls = 0;
  const get = refreshingCache({
    ttlMs: 100,
    failureTtlMs: 50,
    now: () => clock.t,
    load: () => {
      const load = loads[Math.min(calls, loads.length - 1)];
      calls += 1;
      if (!load) throw new Error("no load configured");
      return load();
    },
  });
  return { get, clock, calls: () => calls };
}

const value = (v: string) => () => Promise.resolve(v);
const failure = (message: string) => () => Promise.reject(new Error(message));

describe("refreshingCache", () => {
  const unhandled: unknown[] = [];
  const onUnhandled = (reason: unknown) => unhandled.push(reason);
  beforeEach(() => {
    unhandled.length = 0;
    process.on("unhandledRejection", onUnhandled);
  });
  afterEach(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
    process.off("unhandledRejection", onUnhandled);
    expect(unhandled).toEqual([]);
  });

  test("serves within the TTL without reloading", async () => {
    const c = setup([value("a"), value("b")]);
    await c.get();
    c.clock.t += 99;
    expect(await c.get()).toEqual({ ok: true, value: "a", loadedAt: 1_000, staleError: null });
    expect(c.calls()).toBe(1);
  });

  test("reloads after the TTL", async () => {
    const c = setup([value("a"), value("b")]);
    await c.get();
    c.clock.t += 100;
    expect(await c.get()).toEqual({ ok: true, value: "b", loadedAt: 1_100, staleError: null });
    expect(c.calls()).toBe(2);
  });

  test("concurrent callers share one in-flight load", async () => {
    let release: (v: string) => void = () => {};
    const pending = new Promise<string>((resolve) => {
      release = resolve;
    });
    const c = setup([() => pending]);
    const first = c.get();
    const second = c.get();
    release("shared");
    expect(await first).toEqual(await second);
    expect((await first).ok && (await first)).toMatchObject({ value: "shared" });
    expect(c.calls()).toBe(1);
  });

  test("a failed refresh returns the last good value with staleError", async () => {
    const c = setup([value("a"), failure("boom")]);
    await c.get();
    c.clock.t += 150;
    const result = await c.get();
    expect(result).toMatchObject({ ok: true, value: "a", loadedAt: 1_000 });
    expect(result.ok && result.staleError).toEqual(new Error("boom"));
  });

  test("a stale value is served without reloading during failureTtlMs", async () => {
    const c = setup([value("a"), failure("boom"), value("b")]);
    await c.get();
    c.clock.t += 150;
    await c.get();
    c.clock.t += 49;
    expect(await c.get()).toMatchObject({ ok: true, value: "a", staleError: new Error("boom") });
    expect(c.calls()).toBe(2);
  });

  test("a success after a failed refresh clears staleError", async () => {
    const c = setup([value("a"), failure("boom"), value("b")]);
    await c.get();
    c.clock.t += 150;
    await c.get();
    c.clock.t += 50;
    expect(await c.get()).toEqual({ ok: true, value: "b", loadedAt: 1_200, staleError: null });
  });

  test("concurrent callers share a failing load, and the next call after failureTtlMs retries", async () => {
    let reject: (e: Error) => void = () => {};
    const pending = new Promise<string>((_, rej) => {
      reject = rej;
    });
    const c = setup([() => pending, value("later")]);
    const first = c.get();
    const second = c.get();
    reject(new Error("shared"));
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
});
