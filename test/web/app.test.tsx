// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, test, vi } from "vitest";
import type {
  ChatMessage,
  FleetResponse,
  RecentResponse,
  UsageResponse,
} from "../../src/shared/api";
import { App } from "../../src/web/App";
import { ApiError, createClient, describeError } from "../../src/web/api";
import { Recent } from "../../src/web/Recent";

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

const message = (seq: number, body: string, truncated = false): ChatMessage => ({
  id: `m${seq}`,
  seq,
  sender: `sender-${seq}`,
  body,
  createdAt: "2026-01-01T11:00:00Z",
  parentId: null,
  truncated,
});

const recent: RecentResponse = {
  serverTime: "2026-01-01T12:00:00Z",
  group: ok({
    id: "g",
    name: "group",
    members: [],
    messages: [message(3, "third"), message(1, "first", true), message(2, "second")],
  }),
  clock: ok([
    { steward: "alpha", messageId: "w1", at: "2026-01-01T13:00:00Z", body: "wake-a1" },
    { steward: "beta", messageId: "w2", at: "2026-01-01T13:00:00Z", body: "wake-b" },
    { steward: "alpha", messageId: "w3", at: "2026-01-01T14:00:00Z", body: "wake-a2" },
  ]),
};

const usage: UsageResponse = {
  serverTime: "2026-01-01T12:00:00Z",
  totals: ok({
    since: "2025-12-01T00:00:00Z",
    tokens: 0,
    cost: 0,
    costPartial: false,
    perDay: [],
    perSource: [],
  }),
  quotas: ok([]),
} as unknown as UsageResponse;

function stubFetch(handler: (url: string) => Response | Promise<Response>) {
  vi.stubGlobal("fetch", (url: string) => Promise.resolve(handler(url)));
}

const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });

describe("App loading state", () => {
  test("places each loading panel in its own grid area", () => {
    vi.stubGlobal("fetch", () => new Promise(() => {}));
    render(<App />);
    const area = (name: string) => screen.getByRole("heading", { name }).closest("section");
    expect(area("Alive")?.className).toBe("alive");
    expect(area("Recently")?.className).toBe("recent");
    expect(area("Tokens")?.className).toBe("tokens");
  });
});

describe("App banner", () => {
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
    expect(await screen.findByText("third")).toBeTruthy();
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

describe("api client", () => {
  test("prefixes the base url and drops a trailing slash", async () => {
    const calls: string[] = [];
    const client = createClient("https://x.test/", (async (url: string) => {
      calls.push(url);
      return json(fleet);
    }) as unknown as typeof fetch);
    await client.fleet(new AbortController().signal);
    expect(calls).toEqual(["https://x.test/api/fleet"]);
  });

  test("describes errors", () => {
    expect(describeError(new ApiError(403))).toBe("403: not allowed");
    expect(describeError(new ApiError(500))).toBe("500: request failed");
    expect(describeError(new ApiError(null))).toBe("server unreachable");
  });
});

describe("Recent", () => {
  const now = Date.parse("2026-01-01T12:00:00Z");

  test("orders messages oldest first by seq", () => {
    render(<Recent recent={recent} now={now} />);
    const text = screen.getAllByRole("listitem").map((li) => li.textContent ?? "");
    const order = ["first", "second", "third"].map((b) => text.findIndex((t) => t.includes(b)));
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(order.every((i) => i >= 0)).toBe(true);
  });

  test("renders every group message inside the feed container", () => {
    const { container } = render(<Recent recent={recent} now={now} />);
    const feed = container.querySelector(".feed");
    expect(Array.from(feed?.querySelectorAll("li") ?? []).map((li) => li.textContent)).toEqual([
      expect.stringContaining("first"),
      expect.stringContaining("second"),
      expect.stringContaining("third"),
    ]);
  });

  test("groups wakes per steward", () => {
    render(<Recent recent={recent} now={now} />);
    const alpha = screen.getByRole("heading", { name: "alpha" }).parentElement;
    expect(alpha?.textContent).toContain("wake-a1");
    expect(alpha?.textContent).toContain("wake-a2");
    expect(alpha?.textContent).not.toContain("wake-b");
  });

  test("marks truncated messages", () => {
    render(<Recent recent={recent} now={now} />);
    expect(screen.getAllByText("(truncated)")).toHaveLength(1);
  });
});
