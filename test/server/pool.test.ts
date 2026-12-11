import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { createSlotPool, type Release } from "../../src/server/pool";

const settled = async <T>(promise: Promise<T>): Promise<{ done: boolean; value?: T }> => {
  const marker = Symbol("pending");
  const value = await Promise.race([promise, Promise.resolve(marker)]);
  return value === marker ? { done: false } : { done: true, value: value as T };
};

describe("createSlotPool", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  test("grants up to its size at once", async () => {
    const pool = createSlotPool(2);
    const grants = await Promise.all([pool.acquire(1_000), pool.acquire(1_000)]);
    expect(grants.map((g) => typeof g)).toEqual(["function", "function"]);
  });

  test("a waiter gets the slot when a holder releases it", async () => {
    const pool = createSlotPool(1);
    const first = (await pool.acquire(1_000)) as Release;
    const second = pool.acquire(1_000);
    expect((await settled(second)).done).toBe(false);
    first();
    expect(typeof (await second)).toBe("function");
  });

  test("waiters are served in the order they asked", async () => {
    const pool = createSlotPool(1);
    const holder = (await pool.acquire(1_000)) as Release;
    const order: string[] = [];
    const a = pool.acquire(1_000).then((release) => {
      order.push("a");
      return release;
    });
    const b = pool.acquire(1_000).then((release) => {
      order.push("b");
      return release;
    });
    holder();
    (await a)?.();
    await b;
    expect(order).toEqual(["a", "b"]);
  });

  test("a waiter that times out gets null and leaves the queue", async () => {
    const pool = createSlotPool(1);
    const holder = (await pool.acquire(1_000)) as Release;
    const late = pool.acquire(200);
    vi.advanceTimersByTime(200);
    expect(await late).toBeNull();
    const next = pool.acquire(1_000);
    holder();
    expect(typeof (await next)).toBe("function");
  });

  test("releasing twice frees one slot", async () => {
    const pool = createSlotPool(1);
    const holder = (await pool.acquire(1_000)) as Release;
    holder();
    holder();
    const taken = await pool.acquire(1_000);
    const waiting = pool.acquire(1_000);
    expect((await settled(waiting)).done).toBe(false);
    taken?.();
    expect(typeof (await waiting)).toBe("function");
  });

  test("a released slot with no waiters is granted to the next caller at once", async () => {
    const pool = createSlotPool(1);
    ((await pool.acquire(1_000)) as Release)();
    expect((await settled(pool.acquire(1_000))).done).toBe(true);
  });
});
