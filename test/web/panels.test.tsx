// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, test } from "vitest";
import type {
  ChatMessage,
  FleetResponse,
  HealthCheck,
  RecentResponse,
  SessionView,
  SourceError,
  StewardView,
  UsageResponse,
} from "../../src/shared/api";
import { Fleet, FleetHeader, HealthCard, StewardRow } from "../../src/web/Fleet";
import { Recent } from "../../src/web/Recent";
import { fixtureClient } from "../../src/web/stories/fixtures";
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

const rowParts = (row: HTMLElement) => ({
  title: row.querySelector(".ui-row-title")?.textContent,
  pills: [...row.querySelectorAll(".ui-pill")].map((pill) => pill.textContent),
  age: row.querySelector(".ui-row-age")?.textContent,
  meta: [...row.querySelectorAll(".ui-row-meta > span")].map((item) => item.textContent),
});

const rowsIn = (name: string) =>
  within(screen.getByRole("region", { name })).getAllByRole("listitem").map(rowParts);

const fact = (term: string) => screen.getByText(term).nextElementSibling?.textContent;

describe("steward row", () => {
  const show = (fields: Partial<StewardView>) =>
    render(
      <ul>
        <StewardRow steward={{ ...steward, ...fields }} now={NOW} />
      </ul>,
    );

  test("renders name, phase, activity and cause", () => {
    show({});
    expect(rowParts(screen.getByRole("listitem"))).toEqual({
      title: "alpha",
      pills: ["Working"],
      age: "3 min ago",
      meta: ["claude", "model-x", "7 turns", "2 subagents"],
    });
    expect(fact("Started by")).toBe("clock");
    expect(fact("Binding")).toBe("bound");
  });

  test("renders unknown session values as a dash, not zero", () => {
    show({ session: { ...session, model: null, turns: null, subagents: 0 } });
    expect(rowParts(screen.getByRole("listitem")).meta).toEqual([
      "claude",
      "model —",
      "— turns",
      "0 subagents",
    ]);
  });

  test.each<[string, Partial<StewardView>, string[]]>([
    ["no binding", { bindingState: null, sessionId: null }, ["Not running"]],
    ["an ended session", { bindingState: "failed", detail: "process exited" }, ["Not running"]],
    ["a failed start", { bindingState: "failed", detail: "start failed: boom" }, ["Start failed"]],
    ["a start under way", { bindingState: "starting" }, ["Starting"]],
    ["a live binding", { bindingState: "live" }, ["Session not found"]],
  ])("labels %s without a session", (_, fields, pills) => {
    show({ session: null, ...fields });
    expect(rowParts(screen.getByRole("listitem")).pills).toEqual(pills);
  });

  test("flags a failed binding whose session is still listed", () => {
    show({ bindingState: "failed", detail: "thread no longer listed" });
    expect(rowParts(screen.getByRole("listitem")).pills).toEqual(["Binding failed", "Working"]);
  });

  test("renders delivery as reachable with the queued count", () => {
    show({ pending: 3 });
    expect(fact("Delivery")).toBe("reachable (3 queued)");
  });

  test("renders delivery as unknown when reachability is not reported", () => {
    show({ reachable: null });
    expect(fact("Delivery")).toBe("—");
  });

  test("keeps the queued count when reachability is not reported", () => {
    show({ reachable: null, pending: 3 });
    expect(fact("Delivery")).toBe("— (3 queued)");
  });

  test("flags an unreachable steward without expanding it", () => {
    show({ reachable: false });
    expect(rowParts(screen.getByRole("listitem")).pills).toEqual(["Unreachable", "Working"]);
  });
});

describe("fleet header", () => {
  const stat = (label: string) => screen.getByText(label).previousElementSibling?.textContent;

  test("counts phases across stewards and other sessions, and failing checks", () => {
    render(
      <FleetHeader
        fleet={fleetWith({
          stewards: ok([steward]),
          otherSessions: ok([{ ...session, id: "sess-0002" }]),
          health: ok([{ name: "bellhop", ok: false, detail: "" }]),
        })}
      />,
    );
    expect([stat("Working"), stat("Idle"), stat("Failing checks")]).toEqual(["2", "0", "1"]);
    expect(screen.getByText("1 agent and 1 other live session")).toBeTruthy();
  });

  test("shows counts of an unread source as unknown", () => {
    render(
      <FleetHeader
        fleet={fleetWith({
          stewards: failed({ source: "bellhop", command: "bellhop agents", message: "boom" }),
        })}
      />,
    );
    expect(stat("Working")).toBe("—Not known");
    expect(stat("Failing checks")).toBe("0");
  });
});

describe("fleet section", () => {
  test("renders a steward error without hiding health or other sessions", () => {
    const fleet = fleetWith({
      stewards: failed({ source: "bellhop", command: "bellhop agents", message: "boom" }),
      health: ok([{ name: "bellhop", ok: true, detail: "" }]),
    });
    render(
      <>
        <Fleet fleet={fleet} now={NOW} />
        <HealthCard health={fleet.health} now={NOW} />
      </>,
    );
    expect(within(screen.getByRole("alert")).getByText("bellhop agents")).toBeTruthy();
    expect(screen.getByText("bellhop")).toBeTruthy();
    expect(screen.getByText("No other live sessions.")).toBeTruthy();
  });

  test("lists failing health checks in server order and folds the passing ones", () => {
    const checks: HealthCheck[] = [
      { name: "hooklinesinker", ok: false, detail: "socket missing" },
      { name: "bellhop", ok: true, detail: "" },
      { name: "callboard", ok: false, detail: "" },
      { name: "ringleader", ok: true, detail: "ready" },
    ];
    render(<HealthCard health={ok(checks)} now={NOW} />);
    expect(rowsIn("Health").map(({ title, pills }) => [title, ...pills])).toEqual([
      ["hooklinesinker", "Failing"],
      ["callboard", "Failing"],
      ["bellhop", "Passing"],
      ["ringleader", "Passing"],
    ]);
    const folded = screen.getByText("2 passing").closest("details");
    expect(folded?.open).toBe(false);
    expect(
      [...(folded?.querySelectorAll(".ui-row-title") ?? [])].map((t) => t.textContent),
    ).toEqual(["bellhop", "ringleader"]);
    expect(screen.getByText("socket missing").closest("details")).toBeNull();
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
    expect(rowsIn("Other live sessions")).toEqual([
      {
        title: "fix the build",
        pills: ["Idle"],
        age: "30s ago",
        meta: ["codex", "repo-a / main", `started ${clockTime("2026-01-01T10:00:00Z")}`],
      },
      {
        title: "pi session",
        pills: ["Waiting"],
        age: "3 min ago",
        meta: ["b"],
      },
    ]);
  });

  test("names an untitled session by harness, repository and start", () => {
    const untitled = {
      ...session,
      title: null,
      harness: "codex",
      repo: "repo-a",
      branch: null,
      startedAt: "2026-01-01T10:00:00Z",
    };
    render(<Fleet fleet={fleetWith({ otherSessions: ok([untitled]) })} now={NOW} />);
    expect(rowsIn("Other live sessions").map(({ title, meta }) => [title, meta])).toEqual([
      [`codex · repo-a · started ${clockTime("2026-01-01T10:00:00Z")}`, []],
    ]);
  });

  test("groups agents by the group of their owner", async () => {
    const response = await fixtureClient("roster").work(new AbortController().signal);
    const stewards = ["example-extra", "example-monitor", "example-lead-a", "alpha"].map(
      (name) => ({ ...steward, name }),
    );
    render(<Fleet fleet={fleetWith({ stewards: ok(stewards) })} work={response} now={NOW} />);
    expect(
      screen
        .getAllByRole("region")
        .map((region) => [
          region.querySelector("h2 > span")?.textContent,
          [...region.querySelectorAll(".ui-row-title")].map((title) => title.textContent),
        ]),
    ).toEqual([
      ["Stewards", ["alpha"]],
      ["Leads", ["example-lead-a"]],
      ["Monitors", ["example-monitor"]],
      ["Other", ["example-extra"]],
      ["Other live sessions", []],
    ]);
  });

  test("lists all agents in one card while work is unavailable", () => {
    render(<Fleet fleet={fleetWith({ stewards: ok([steward]) })} work={null} now={NOW} />);
    expect(rowsIn("Agents").map(({ title }) => title)).toEqual(["alpha"]);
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
    render(<Recent recent={recent} now={NOW} />);
    const messages = within(screen.getByRole("region", { name: "Group messages" }));
    expect(
      messages
        .getAllByRole("listitem")
        .map((li) => [
          rowParts(li).title,
          rowParts(li).age,
          li.querySelector(".ui-row-extra")?.textContent,
        ]),
    ).toEqual([
      ["sender-1", "1 h ago", "first (truncated)"],
      ["sender-2", "1 h ago", "second"],
      ["sender-3", "1 h ago", "third"],
    ]);
  });

  test("shows escaped newlines in a message as line breaks", () => {
    const wake = {
      steward: "alpha",
      messageId: "w9",
      at: "2026-01-01T13:00:00Z",
      body: "first\\nsecond\\r\\n<b>third</b>",
    };
    const { container } = render(
      <Recent recent={{ ...recent, clockWakes: ok([wake]) }} now={NOW} />,
    );
    expect(
      [...container.querySelectorAll(".ui-message")].map((message) => message.textContent),
    ).toContain("first\nsecond\n<b>third</b>");
  });

  test("groups wakes per steward", () => {
    render(<Recent recent={recent} now={NOW} />);
    const wakes = within(screen.getByRole("region", { name: "Clock wakes" }));
    expect(
      wakes
        .getAllByRole("listitem")
        .map((li) => [rowParts(li).title, li.querySelector(".ui-message")?.textContent]),
    ).toEqual([
      ["alpha", "wake-a1"],
      ["alpha", "wake-a2"],
      ["beta", "wake-b"],
    ]);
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
    expect(screen.getAllByRole("heading").map((h) => h.textContent)).toEqual(["Group messages"]);
    expect(screen.getByText("third")).toBeTruthy();
  });

  test("shows the clock section with its heading when the clock is configured", () => {
    render(<Recent recent={recent} now={NOW} />);
    expect(screen.getByRole("heading", { name: "Clock wakes" })).toBeTruthy();
  });
});

describe("usage section", () => {
  test("leads with the fullest current limit, also while token usage is paused", async () => {
    const limits = await fixtureClient("paused").limits(new AbortController().signal);
    render(
      <Usage
        usage={{ serverTime: "2026-01-01T12:00:00Z", paused: true }}
        usageNow={NOW}
        limits={limits}
        limitsNow={NOW}
      />,
    );
    const label = screen.getByText("Claude Code · Weekly used");
    expect(label.previousElementSibling?.textContent).toBe("93%");
  });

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
  };
  const view = (shown: UsageResponse) => (
    <Usage usage={shown} usageNow={NOW} limits={null} limitsNow={NOW} />
  );

  test("renders per-day rows in order and the partial marker", () => {
    render(view(usage));
    const days = within(screen.getByRole("region", { name: "Tokens per day" }));
    expect(days.getAllByRole("listitem").map((li) => li.textContent)).toEqual([
      "2025-12-301,000",
      "2025-12-312,000",
      "2026-01-013,000",
    ]);
    expect(screen.getByText("Cost (partial)").previousElementSibling?.textContent).toBe("$1.50+");
  });

  test("shortens large amounts and keeps the full token count within reach", () => {
    const large = {
      ...totals,
      tokens: 32_377_823_359,
      cost: 16_606.61,
      perHarness: [
        { harness: "claude", tokens: 24_283_367_519, cost: 12_406.4, costPartial: false },
        { harness: "codex", tokens: 8_094_455_840, cost: 4200.21, costPartial: true },
        { harness: "pi", tokens: 1000, cost: 0, costPartial: false },
      ],
    };
    render(view({ ...usage, totals: ok(large) }));
    const tokens = screen.getByTitle("32,377,823,359");
    expect(within(tokens).getByText("32.4B")).toBeTruthy();
    expect(within(tokens).getByText("32,377,823,359").className).toBe("ui-hidden");
    expect(screen.getByText("Cost (partial)").previousElementSibling?.textContent).toBe(
      "$16,606.61+",
    );
    const harnesses = within(screen.getByRole("region", { name: "Per harness" }));
    expect(harnesses.getByText("75% of all tokens")).toBeTruthy();
    expect(harnesses.getByText("<1% of all tokens")).toBeTruthy();
    expect(harnesses.getByText("Partial cost").title).toBe(
      "Some of this usage has no known price, so the real cost may be higher.",
    );
  });

  test("shows an unknown cost as unknown", () => {
    render(view({ ...usage, totals: ok({ ...totals, cost: null }) }));
    expect(screen.getByText("Cost (partial)").previousElementSibling?.textContent).toBe(
      "—Not known",
    );
  });

  test("renders a stale note over the last totals", () => {
    const stale = { source: "ringleader" as const, command: "rl usage", message: "timed out" };
    render(view({ ...usage, totals: staleOk(totals, stale) }));
    expect(screen.getByText(/stale since 1 min ago/)).toBeTruthy();
    expect(screen.getByText("rl usage")).toBeTruthy();
    expect(screen.getByText("6,000")).toBeTruthy();
  });
});
