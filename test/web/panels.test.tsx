// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, test } from "vitest";
import type {
  ChatMessage,
  FleetResponse,
  HealthCheck,
  QuotaWindow,
  RecentResponse,
  SessionView,
  Sourced,
  SourceError,
  StewardView,
  UsageResponse,
} from "../../src/shared/api";
import { Fleet, StewardCard } from "../../src/web/Fleet";
import { Recent } from "../../src/web/Recent";
import { clockTime } from "../../src/web/time";
import { Usage } from "../../src/web/Usage";

afterEach(cleanup);

const NOW = Date.parse("2026-01-01T12:00:00Z");

const ok = <T,>(data: T) => ({
  ok: true as const,
  data,
  fetchedAt: "2026-01-01T11:59:00Z",
  warnings: [] as string[],
  stale: null,
});

const failed = (error: SourceError) => ({
  ok: false as const,
  error,
  fetchedAt: "2026-01-01T12:00:00Z",
  warnings: [] as string[],
});

const staleOk = <T,>(data: T, stale: SourceError) => ({ ...ok(data), stale });

const session: SessionView = {
  id: "sess-0001",
  harness: "claude",
  title: null,
  phase: "working",
  lastEvent: null,
  observedAt: "2026-01-01T11:57:00Z",
  startedAt: null,
  model: "model-x",
  effort: null,
  turns: 7,
  subagents: 2,
  repo: null,
  branch: null,
};

const steward: StewardView = {
  name: "alpha",
  harness: "claude",
  configured: true,
  bindingState: "bound",
  cause: "clock",
  detail: null,
  sessionId: "sess-0001",
  session,
  reachable: true,
  pending: 0,
};

function fleetWith(parts: Partial<Omit<FleetResponse, "serverTime">>): FleetResponse {
  return {
    serverTime: "2026-01-01T12:00:00Z",
    stewards: ok([]),
    otherSessions: ok([]),
    health: ok([]),
    ...parts,
  };
}

const rowsOf = (table: HTMLElement) =>
  within(table)
    .getAllByRole("row")
    .slice(1)
    .map((row) =>
      within(row)
        .getAllByRole("cell")
        .map((cell) => cell.textContent?.trim()),
    );

describe("steward card", () => {
  test("renders name, phase and cause", () => {
    render(<StewardCard steward={steward} now={NOW} />);
    expect(screen.getByText("alpha")).toBeTruthy();
    expect(screen.getByLabelText("phase working")).toBeTruthy();
    expect(screen.getByText("clock")).toBeTruthy();
    expect(screen.getByText("3 min ago")).toBeTruthy();
  });

  test("renders a steward without a session as unbound", () => {
    render(<StewardCard steward={{ ...steward, session: null, sessionId: null }} now={NOW} />);
    expect(screen.getByText("unbound")).toBeTruthy();
  });

  test("renders a bound steward whose session is missing as session not found", () => {
    render(<StewardCard steward={{ ...steward, session: null }} now={NOW} />);
    expect(screen.getByText("session not found")).toBeTruthy();
    expect(screen.getByRole("img", { name: "session not found" })).toBeTruthy();
  });

  test("renders delivery as reachable with the queued count", () => {
    render(<StewardCard steward={{ ...steward, pending: 3 }} now={NOW} />);
    expect(screen.getByText("reachable (3 queued)")).toBeTruthy();
  });

  test("renders delivery as unknown when reachability is not reported", () => {
    render(<StewardCard steward={{ ...steward, reachable: null }} now={NOW} />);
    expect(screen.getByText("unknown")).toBeTruthy();
  });
});

describe("fleet section", () => {
  test("renders a steward error without hiding health or other sessions", () => {
    const fleet = fleetWith({
      stewards: failed({ source: "bellhop", command: "bellhop agents", message: "boom" }),
      health: ok([{ name: "bellhop", ok: true, detail: "" }]),
    });
    render(<Fleet fleet={fleet} now={NOW} />);
    expect(within(screen.getByRole("alert")).getByText("bellhop agents")).toBeTruthy();
    expect(screen.getByText("bellhop")).toBeTruthy();
    expect(screen.getByText("No other live sessions.")).toBeTruthy();
  });

  test("lists health checks in server order with failing ones marked", () => {
    const checks: HealthCheck[] = [
      { name: "hooklinesinker", ok: false, detail: "socket missing" },
      { name: "bellhop", ok: true, detail: "" },
      { name: "callboard", ok: false, detail: "" },
    ];
    const { container } = render(<Fleet fleet={fleetWith({ health: ok(checks) })} now={NOW} />);
    const items = [...container.querySelectorAll(".health li")];
    expect(items.map((li) => li.textContent)).toEqual([
      "failing hooklinesinker socket missing",
      "ok bellhop",
      "failing callboard",
    ]);
    expect(items.map((li) => li.className)).toEqual(["fail", "ok", "fail"]);
  });

  test("lists other live sessions with their harness, title, phase and place", () => {
    const sessions: SessionView[] = [
      {
        ...session,
        id: "sess-0002",
        harness: "codex",
        title: "fix the build",
        phase: "idle",
        repo: "repo-a",
        branch: "main",
        startedAt: "2026-01-01T10:00:00Z",
        observedAt: "2026-01-01T11:59:30Z",
      },
      { ...session, id: "sess-0003", harness: "pi", phase: "waiting", repo: null, branch: "b" },
    ];
    render(<Fleet fleet={fleetWith({ otherSessions: ok(sessions) })} now={NOW} />);
    expect(rowsOf(screen.getByRole("table"))).toEqual([
      [
        "codex",
        "fix the build",
        "idle",
        "repo-a / main",
        clockTime("2026-01-01T10:00:00Z"),
        "30s ago",
      ],
      ["pi", "-", "waiting", "b", "-", "3 min ago"],
    ]);
    expect(screen.getByLabelText("phase idle").className).toBe("dot idle");
    expect(screen.getByLabelText("phase waiting").className).toBe("dot other");
  });

  test("says when there are no other live sessions", () => {
    render(<Fleet fleet={fleetWith({})} now={NOW} />);
    expect(screen.getByText("No other live sessions.")).toBeTruthy();
  });
});

const message = (seq: number, body: string, bodyTruncated = false): ChatMessage => ({
  id: `m${seq}`,
  seq,
  sender: `sender-${seq}`,
  body,
  createdAt: "2026-01-01T11:00:00Z",
  parentId: null,
  bodyTruncated,
});

const group = {
  id: "g",
  name: "group",
  members: [],
  messages: [message(3, "third"), message(1, "first", true), message(2, "second")],
};

const recent: RecentResponse = {
  serverTime: "2026-01-01T12:00:00Z",
  group: ok(group),
  clockWakes: ok([
    { steward: "alpha", messageId: "w1", at: "2026-01-01T13:00:00Z", body: "wake-a1" },
    { steward: "beta", messageId: "w2", at: "2026-01-01T13:00:00Z", body: "wake-b" },
    { steward: "alpha", messageId: "w3", at: "2026-01-01T14:00:00Z", body: "wake-a2" },
  ]),
};

describe("recent section", () => {
  test("renders group messages inside the feed oldest first by seq", () => {
    const { container } = render(<Recent recent={recent} now={NOW} />);
    const feed = container.querySelector(".feed");
    expect(Array.from(feed?.querySelectorAll("li") ?? []).map((li) => li.textContent)).toEqual([
      "sender-1 1 h agofirst (truncated)",
      "sender-2 1 h agosecond",
      "sender-3 1 h agothird",
    ]);
  });

  test("groups wakes per steward", () => {
    render(<Recent recent={recent} now={NOW} />);
    const wakesOf = (name: string) =>
      within(screen.getByRole("heading", { name }).parentElement as HTMLElement)
        .getAllByRole("listitem")
        .map((li) => li.textContent);
    expect(wakesOf("alpha")).toEqual([
      expect.stringContaining("wake-a1"),
      expect.stringContaining("wake-a2"),
    ]);
    expect(wakesOf("beta")).toEqual([expect.stringContaining("wake-b")]);
  });

  test("marks truncated messages", () => {
    render(<Recent recent={recent} now={NOW} />);
    expect(screen.getAllByText("(truncated)")).toHaveLength(1);
  });

  test("renders a clock error while still showing the group", () => {
    const part = failed({ source: "callboard", command: "callboard history", message: "boom" });
    render(<Recent recent={{ ...recent, clockWakes: part }} now={NOW} />);
    const alert = screen.getByRole("alert");
    expect(within(alert).getByText("callboard history")).toBeTruthy();
    expect(screen.getByText("third")).toBeTruthy();
  });

  test("renders a stale note over the last group messages", () => {
    const stale = {
      source: "callboard" as const,
      command: "callboard group",
      message: "timed out",
    };
    render(<Recent recent={{ ...recent, group: staleOk(group, stale) }} now={NOW} />);
    expect(screen.getByText(/stale since 1 min ago/)).toBeTruthy();
    expect(screen.getByText("callboard group")).toBeTruthy();
    expect(screen.getByText("third")).toBeTruthy();
  });

  test("says when there are no messages or wakes", () => {
    render(
      <Recent
        recent={{ ...recent, group: ok({ ...group, messages: [] }), clockWakes: ok([]) }}
        now={NOW}
      />,
    );
    expect(screen.getByText("No messages.")).toBeTruthy();
    expect(screen.getByText("No clock wakes.")).toBeTruthy();
  });

  test("omits the clock section when the server has no clock handle", () => {
    render(<Recent recent={{ ...recent, clockWakes: null }} now={NOW} />);
    expect(screen.getAllByRole("heading").map((h) => h.textContent)).toEqual([
      "Recently",
      "Group messages",
    ]);
    expect(screen.getByText("third")).toBeTruthy();
  });

  test("shows the clock section with its heading when the clock is configured", () => {
    render(<Recent recent={recent} now={NOW} />);
    expect(screen.getByRole("heading", { name: "Clock wakes" })).toBeTruthy();
  });
});

describe("usage section", () => {
  const quota: QuotaWindow = {
    harness: "harness-a",
    window: "5h",
    usedPercent: 42,
    windowMinutes: 300,
    resetsAt: "2026-01-01T14:00:00Z",
    asOf: "2026-01-01T11:59:00Z",
    planType: null,
  };
  const totals = {
    since: "2025-12-30T00:00:00Z",
    days: 3,
    homes: [],
    tokens: 6000,
    cost: 1.5,
    costPartial: true,
    perDay: [
      { day: "2025-12-30", tokens: 1000 },
      { day: "2025-12-31", tokens: 2000 },
      { day: "2026-01-01", tokens: 3000 },
    ],
    perHarness: [{ harness: "claude", tokens: 6000, cost: 1.5, costPartial: true }],
  };
  const usage: UsageResponse = {
    serverTime: "2026-01-01T12:00:00Z",
    totals: ok(totals),
    quotas: ok([quota]),
  };

  test("renders per-day rows in order, the partial marker and a quota percentage", () => {
    render(<Usage usage={usage} now={NOW} />);
    const days = document.querySelectorAll(".days .label");
    expect([...days].map((d) => d.textContent)).toEqual(["2025-12-30", "2025-12-31", "2026-01-01"]);
    expect(screen.getByText("partial")).toBeTruthy();
    expect(screen.getByText("42%")).toBeTruthy();
    expect(screen.getByText("resets in 2 h")).toBeTruthy();
  });

  test("renders a quota error while still showing the totals", () => {
    const part: Sourced<QuotaWindow[]> = failed({
      source: "ringleader",
      command: "rl quota",
      message: "boom",
    });
    render(<Usage usage={{ ...usage, quotas: part }} now={NOW} />);
    const alert = screen.getByRole("alert");
    expect(within(alert).getByText("rl quota")).toBeTruthy();
    expect(within(alert).getByText("boom")).toBeTruthy();
    expect(screen.getByText("6,000")).toBeTruthy();
  });

  test("renders a stale note over the last totals", () => {
    const stale = { source: "ringleader" as const, command: "rl usage", message: "timed out" };
    render(<Usage usage={{ ...usage, totals: staleOk(totals, stale) }} now={NOW} />);
    expect(screen.getByText(/stale since 1 min ago/)).toBeTruthy();
    expect(screen.getByText("rl usage")).toBeTruthy();
    expect(screen.getByText("6,000")).toBeTruthy();
  });
});
