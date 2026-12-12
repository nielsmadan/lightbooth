// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, test, vi } from "vitest";
import type { FleetResponse, RecentResponse, UsageResponse } from "../../src/shared/api";
import { App } from "../../src/web/App";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const ok = <T,>(data: T) => ({
  ok: true as const,
  data,
  fetchedAt: "2026-01-01T11:59:00Z",
  warnings: [] as string[],
  stale: null,
});

const fleet: FleetResponse = {
  serverTime: "2026-01-01T12:00:00Z",
  stewards: ok([]),
  otherSessions: ok([]),
  health: ok([]),
};

const recent: RecentResponse = {
  serverTime: "2026-01-01T12:00:00Z",
  group: ok({
    id: "g",
    name: "group",
    members: [],
    messages: [
      {
        id: "m1",
        seq: 1,
        sender: "sender-1",
        body: "hello group",
        createdAt: "2026-01-01T11:00:00Z",
        parentId: null,
        bodyTruncated: false,
      },
    ],
  }),
  clockWakes: ok([]),
};

const usage: UsageResponse = {
  serverTime: "2026-01-01T12:00:00Z",
  totals: ok({
    since: "2025-12-01T00:00:00Z",
    days: 7,
    homes: [],
    tokens: 0,
    cost: 0,
    costPartial: false,
    perDay: [],
    perHarness: [],
  }),
  quotas: ok([]),
};

function stubFetch(handler: (url: string) => Response | Promise<Response>) {
  vi.stubGlobal("fetch", (url: string) => Promise.resolve(handler(url)));
}

const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });

describe("App loading state", () => {
  test("places each loading panel in its own grid area", () => {
    vi.stubGlobal("fetch", () => new Promise(() => {}));
    render(<App />);
    const area = (name: string) => screen.getByRole("heading", { name }).closest("section");
    expect(area("Alive")?.className).toBe("fleet");
    expect(area("Recently")?.className).toBe("recent");
    expect(area("Tokens")?.className).toBe("usage");
  });
});

describe("App banner", () => {
  test("shows the server's error message in the banner", async () => {
    stubFetch(
      () =>
        new Response(JSON.stringify({ error: "forbidden: login not allowed" }), { status: 403 }),
    );
    render(<App />);
    expect((await screen.findByRole("alert")).textContent).toBe(
      "403: forbidden: login not allowed",
    );
  });

  test("shows a 403 banner", async () => {
    stubFetch(() => new Response("no", { status: 403 }));
    render(<App />);
    expect((await screen.findByRole("alert")).textContent).toBe("403: not allowed");
  });

  test("shows server unreachable", async () => {
    vi.stubGlobal("fetch", () => Promise.reject(new TypeError("down")));
    render(<App />);
    expect((await screen.findByRole("alert")).textContent).toBe("server unreachable");
  });

  test("renders data from all three endpoints", async () => {
    stubFetch((url) =>
      json(url.endsWith("/api/fleet") ? fleet : url.endsWith("/api/recent") ? recent : usage),
    );
    render(<App />);
    expect(await screen.findByText("hello group")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

describe("App poll intervals", () => {
  test("polls fleet every 10 s, recent every 30 s and usage every 300 s", async () => {
    vi.useFakeTimers();
    try {
      const counts = { fleet: 0, recent: 0, usage: 0 };
      stubFetch((url) => {
        const name = (["fleet", "recent", "usage"] as const).find((n) => url.endsWith(`/api/${n}`));
        if (name) counts[name] += 1;
        return json(name === "fleet" ? fleet : name === "recent" ? recent : usage);
      });
      render(<App />);
      await act(async () => {});
      expect(counts).toEqual({ fleet: 1, recent: 1, usage: 1 });
      await act(async () => {
        await vi.advanceTimersByTimeAsync(30_000);
      });
      expect(counts).toEqual({ fleet: 4, recent: 2, usage: 1 });
      await act(async () => {
        await vi.advanceTimersByTimeAsync(270_000);
      });
      expect(counts).toEqual({ fleet: 31, recent: 11, usage: 2 });
    } finally {
      vi.useRealTimers();
    }
  });
});
