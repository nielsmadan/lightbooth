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
});
