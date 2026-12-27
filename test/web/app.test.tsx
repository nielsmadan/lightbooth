// @vitest-environment jsdom
import { act, cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import type {
  FleetResponse,
  LimitsResponse,
  RecentResponse,
  UsageResponse,
} from "../../src/shared/api";
import { App } from "../../src/web/App";

beforeEach(() => {
  window.history.replaceState(null, "", "/#fleet");
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.history.replaceState(null, "", "/");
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
  report: ok({
    status: "missing" as const,
    generatedAt: null,
    zone: "Europe/Berlin",
    days: [],
    notes: ["snapshot_missing"],
    rows: [],
    coverage: [],
  }),
};

const limits: LimitsResponse = { serverTime: "2026-01-01T12:00:00Z", limits: ok([]) };

function stubFetch(handler: (url: string) => Response | Promise<Response>) {
  vi.stubGlobal("fetch", (url: string) =>
    Promise.resolve(url.endsWith("/api/limits") ? json(limits) : handler(url)),
  );
}

const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });

describe("App loading state", () => {
  test("shows a loading card for each Fleet read", () => {
    vi.stubGlobal("fetch", () => new Promise(() => {}));
    render(<App />);
    for (const name of ["Agents", "Group messages"]) {
      expect(within(screen.getByRole("region", { name })).getByText("Loading...")).toBeTruthy();
    }
    expect(screen.queryByRole("heading", { name: "Usage" })).toBeNull();
  });
});

describe("Usage view", () => {
  test("routes to Usage and places the panel outside Fleet", async () => {
    stubFetch((url) =>
      json(url.endsWith("/api/fleet") ? fleet : url.endsWith("/api/recent") ? recent : usage),
    );
    render(<App />);
    expect(await screen.findByText("hello group")).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "Usage" })).toBeNull();
    const link = screen.getByRole("link", { name: "Usage" });
    expect(link.getAttribute("href")).toBe("#usage");
    await act(async () => {
      window.location.hash = "#usage";
      window.dispatchEvent(new HashChangeEvent("hashchange"));
    });
    expect(await screen.findByText("No subscription accounts.")).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Usage", level: 1 })).toBeTruthy();
    expect(link.getAttribute("aria-current")).toBe("page");
    expect(screen.queryByRole("region", { name: "Agents" })).toBeNull();
  });

  test("shows switched-off usage without an error banner", async () => {
    window.history.replaceState(null, "", "/#usage");
    stubFetch(() => json({ serverTime: "2026-01-01T12:00:00Z", off: true }));
    render(<App />);
    expect(await screen.findByText("Token usage is off")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  test("shows usage failures on Fleet", async () => {
    stubFetch((url) =>
      url.endsWith("/api/usage")
        ? new Response("no", { status: 403 })
        : json(url.endsWith("/api/fleet") ? fleet : recent),
    );
    render(<App />);
    expect((await screen.findByRole("alert")).textContent).toBe("403: not allowed");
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

  test("renders Fleet data while usage polling succeeds", async () => {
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
        await vi.advanceTimersByTimeAsync(1_000);
        window.location.hash = "#usage";
        window.dispatchEvent(new HashChangeEvent("hashchange"));
      });
      expect(counts.usage).toBe(1);
      await act(async () => {
        window.location.hash = "#fleet";
        window.dispatchEvent(new HashChangeEvent("hashchange"));
      });
      expect(counts.usage).toBe(1);
      expect(counts).toEqual({ fleet: 2, recent: 2, usage: 1 });
      await act(async () => {
        await vi.advanceTimersByTimeAsync(29_000);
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

test("opens a project at the top of its page and leaves the position alone on the way back", () => {
  vi.stubGlobal(
    "fetch",
    vi.fn(() => new Promise(() => {})),
  );
  const scrollTo = vi.fn();
  vi.stubGlobal("scrollTo", scrollTo);
  window.history.replaceState(null, "", "/#projects");
  render(<App />);
  const go = (hash: string) =>
    act(() => {
      window.history.replaceState(null, "", `/${hash}`);
      window.dispatchEvent(new HashChangeEvent("hashchange"));
    });

  go("#projects/alpha");
  expect(scrollTo.mock.calls).toEqual([[0, 0]]);

  go("#projects");
  expect(scrollTo).toHaveBeenCalledTimes(1);
});
