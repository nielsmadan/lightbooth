// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { usePoll } from "../../src/web/usePoll";

function setHidden(hidden: boolean) {
  Object.defineProperty(document, "hidden", { configurable: true, get: () => hidden });
  document.dispatchEvent(new Event("visibilitychange"));
}

beforeEach(() => {
  vi.useFakeTimers();
  setHidden(false);
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("usePoll", () => {
  test("aborts a request after 20 s and retries after 10 s", async () => {
    const timeout = vi.spyOn(AbortSignal, "timeout").mockImplementation((ms) => {
      const controller = new AbortController();
      setTimeout(() => controller.abort(new Error("timeout")), ms);
      return controller.signal;
    });
    const signals: AbortSignal[] = [];
    const fetcher = vi.fn((signal: AbortSignal) => {
      signals.push(signal);
      return new Promise<string>((_, reject) => {
        signal.addEventListener("abort", () => reject(signal.reason));
      });
    });
    renderHook(() => usePoll(fetcher, 300_000));
    await act(async () => {});
    expect(signals[0]?.aborted).toBe(false);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(19_999);
    });
    expect(signals[0]?.aborted).toBe(false);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
    });
    expect(signals[0]?.aborted).toBe(true);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10_000);
    });
    expect(fetcher).toHaveBeenCalledTimes(2);
    timeout.mockRestore();
  });

  test("polls at the interval", async () => {
    const fetcher = vi.fn().mockResolvedValue("a");
    renderHook(() => usePoll(fetcher, 1000));
    await act(async () => {});
    expect(fetcher).toHaveBeenCalledTimes(1);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });
    expect(fetcher).toHaveBeenCalledTimes(2);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });
    expect(fetcher).toHaveBeenCalledTimes(3);
  });

  test("stops while hidden and refetches on visible when stale", async () => {
    const fetcher = vi.fn().mockResolvedValue("a");
    renderHook(() => usePoll(fetcher, 1000));
    await act(async () => {});
    act(() => setHidden(true));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000);
    });
    expect(fetcher).toHaveBeenCalledTimes(1);
    await act(async () => {
      setHidden(false);
    });
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  test("does not refetch on visible when the data is fresh", async () => {
    const fetcher = vi.fn().mockResolvedValue("a");
    renderHook(() => usePoll(fetcher, 1000));
    await act(async () => {});
    act(() => setHidden(true));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(200);
      setHidden(false);
    });
    expect(fetcher).toHaveBeenCalledTimes(1);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(800);
    });
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  test("drops a response that arrives after a newer one", async () => {
    let resolveFirst: (value: string) => void = () => {};
    const fetcher = vi
      .fn()
      .mockImplementationOnce(
        () =>
          new Promise<string>((r) => {
            resolveFirst = r;
          }),
      )
      .mockResolvedValue("second");
    const { result } = renderHook(() => usePoll(fetcher, 1000));
    await act(async () => {
      setHidden(true);
      setHidden(false);
    });
    expect(result.current.data).toBe("second");
    await act(async () => {
      resolveFirst("first");
    });
    expect(result.current.data).toBe("second");
  });

  test("keeps the last data when a later request fails", async () => {
    const fetcher = vi.fn().mockResolvedValueOnce("a").mockRejectedValue(new Error("down"));
    const { result } = renderHook(() => usePoll(fetcher, 1000));
    await act(async () => {});
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });
    expect(result.current.data).toBe("a");
    expect(result.current.error).toBeInstanceOf(Error);
  });

  test("retries a failed request after 10 s instead of the full interval", async () => {
    const fetcher = vi.fn().mockRejectedValueOnce(new Error("down")).mockResolvedValue("a");
    const { result } = renderHook(() => usePoll(fetcher, 300_000));
    await act(async () => {});
    expect(result.current.error).toBeInstanceOf(Error);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10_000);
    });
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(result.current.data).toBe("a");
    expect(result.current.error).toBeNull();
  });

  test("unmount aborts the in-flight request and leaves no timer", async () => {
    const signals: AbortSignal[] = [];
    let resolve: (value: string) => void = () => {};
    const fetcher = vi.fn(
      (signal: AbortSignal) =>
        new Promise<string>((r) => {
          signals.push(signal);
          resolve = r;
        }),
    );
    const { unmount } = renderHook(() => usePoll(fetcher, 1000));
    await act(async () => {});
    unmount();
    expect(signals[0]?.aborted).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
    await act(async () => {
      resolve("late");
    });
    expect(vi.getTimerCount()).toBe(0);
  });

  test("aborts the running request and fetches at once when intervalMs changes", async () => {
    const signals: AbortSignal[] = [];
    const fetcher = vi.fn((signal: AbortSignal) => {
      signals.push(signal);
      return new Promise<string>(() => {});
    });
    const { rerender } = renderHook(({ ms }) => usePoll(fetcher, ms), {
      initialProps: { ms: 1000 },
    });
    await act(async () => {});
    rerender({ ms: 5000 });
    await act(async () => {});
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(signals.map((s) => s.aborted)).toEqual([true, false]);
  });

  test("polls at the new interval after intervalMs changes", async () => {
    const fetcher = vi.fn().mockResolvedValue("a");
    const { rerender } = renderHook(({ ms }) => usePoll(fetcher, ms), {
      initialProps: { ms: 1000 },
    });
    await act(async () => {});
    rerender({ ms: 5000 });
    await act(async () => {});
    expect(fetcher).toHaveBeenCalledTimes(2);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(4999);
    });
    expect(fetcher).toHaveBeenCalledTimes(2);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
    });
    expect(fetcher).toHaveBeenCalledTimes(3);
  });

  test("a new run aborts the previous request", async () => {
    const signals: AbortSignal[] = [];
    const fetcher = vi.fn((signal: AbortSignal) => {
      signals.push(signal);
      return new Promise<string>(() => {});
    });
    renderHook(() => usePoll(fetcher, 1000));
    await act(async () => {
      setHidden(true);
      setHidden(false);
    });
    expect(signals.map((s) => s.aborted)).toEqual([true, false]);
  });

  test("drops a failure that arrives after a newer success", async () => {
    let rejectFirst: (error: unknown) => void = () => {};
    const fetcher = vi
      .fn()
      .mockImplementationOnce(
        () =>
          new Promise<string>((_, reject) => {
            rejectFirst = reject;
          }),
      )
      .mockResolvedValue("second");
    const { result } = renderHook(() => usePoll(fetcher, 1000));
    await act(async () => {
      setHidden(true);
      setHidden(false);
    });
    expect(result.current.data).toBe("second");
    await act(async () => {
      rejectFirst(new Error("late"));
    });
    expect(result.current).toMatchObject({ data: "second", error: null });
  });
});
