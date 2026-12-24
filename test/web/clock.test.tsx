// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import type {
  ClockLogEntry,
  ClockLogResponse,
  ClockResponse,
  ClockTraceResponse,
  ClockTriggersResponse,
  FleetResponse,
  LeftoverFinding,
  LeftoverSessions,
} from "../../src/shared/api";
import { App, viewOf } from "../../src/web/App";
import type { Client } from "../../src/web/api";
import { ClockView } from "../../src/web/Clock";
import { fixtureClient } from "../../src/web/stories/fixtures";
import { clockTime, unixIso } from "../../src/web/time";

const SERVER_TIME = "2026-01-01T12:00:00Z";
const T = Date.parse(SERVER_TIME) / 1000;

const ok = <T,>(data: T, warnings: string[] = []) => ({
  ok: true as const,
  data,
  fetchedAt: "2026-01-01T11:59:00Z",
  warnings,
  stale: null,
});

const entry = (
  fields: Partial<ClockLogEntry> & Pick<ClockLogEntry, "id" | "at">,
): ClockLogEntry => ({
  runId: "run-0",
  triggerId: null,
  action: "tick",
  target: null,
  outcome: "fired",
  outcomeClass: "ok",
  detail: null,
  job: null,
  exit: null,
  durationMs: null,
  decision: null,
  sessionId: null,
  bellhopMessageId: null,
  message: null,
  cause: null,
  ...fields,
});

const firstPage = [
  entry({
    id: "event:10",
    at: T - 60,
    runId: "run-a",
    action: "run-finish",
    outcome: "finished",
    exit: 0,
    durationMs: 4200,
  }),
  entry({
    id: "event:9",
    at: T - 120,
    runId: "run-b",
    action: "run-start",
    outcome: "started",
    job: "tick",
  }),
  entry({
    id: "event:8",
    at: T - 180,
    runId: "run-c",
    action: "nudge",
    outcome: "paused",
    outcomeClass: "skipped",
    decision: "unavailable",
    detail: "policy store locked",
  }),
];

const olderPage = [
  entry({
    id: "event:7",
    at: T - 600,
    runId: "run-a",
    action: "run-start",
    outcome: "started",
    job: "nudge",
  }),
];

function clockBody(overrides: Partial<ClockResponse> = {}): ClockResponse {
  return {
    serverTime: SERVER_TIME,
    health: ok({
      version: "0.2.0",
      commit: "abc1234",
      generatedAt: T,
      jobs: [
        {
          name: "tick",
          expectedIntervalSecs: 300,
          lastRunAt: T - 120,
          lastSuccessAt: T - 3600,
          lastError: { at: T - 120, message: "exit 1" },
          launchdLastExit: 1,
          failedRuns: [{ startedAt: T - 120, exit: 1 }],
          missedSlots: [T - 900, T - 600],
          unobservedSlots: null,
          healthy: false,
          reason: "last run failed",
        },
      ],
      leftoverSessions: { state: "absent" },
    }),
    selfcheck: ok({
      version: "0.2.0",
      commit: null,
      generatedAt: T,
      checks: [
        { name: "binary_starts", pass: true, message: null },
        { name: "store_opens", pass: false, message: "store missing" },
      ],
    }),
    pause: ok({ decision: "unavailable", reason: "policy store locked" }),
    log: ok({ entries: firstPage, nextBefore: "event:8" }),
    ...overrides,
  };
}

const triggersBody: ClockTriggersResponse = {
  serverTime: SERVER_TIME,
  triggers: ok(
    {
      agents: [
        {
          agent: "alpha",
          phase: null,
          sessionId: null,
          lastTriggerId: "slot:alpha__1",
          lastActionAt: T - 300,
        },
      ],
      triggers: [
        {
          id: "nudge:alpha__2",
          at: T - 100,
          kind: "idle",
          source: "clock",
          target: "alpha",
          actions: ["event:3"],
        },
        {
          id: "slot:alpha__1",
          at: T - 300,
          kind: "schedule",
          source: "clock",
          target: "alpha",
          actions: ["event:1", "event:2"],
        },
      ],
    },
    ["live inventory unavailable"],
  ),
};

const traceBody: ClockTraceResponse = {
  serverTime: SERVER_TIME,
  trace: ok({
    trigger: triggersBody.triggers.ok
      ? (triggersBody.triggers.data.triggers[1] as never)
      : (null as never),
    actions: [
      entry({
        id: "event:2",
        at: T - 290,
        runId: "run-r",
        action: "restart",
        outcome: "fired",
        sessionId: "sess-0002",
      }),
      entry({
        id: "event:1",
        at: T - 300,
        runId: "run-r",
        action: "phase",
        outcome: "sent",
        outcomeClass: "pending",
        bellhopMessageId: "bh_example_0001",
      }),
    ],
    links: { bellhopSessionIds: ["sess-0002"], bellhopMessageIds: null, callboardMessageIds: [] },
  }),
};

const fleetBody: FleetResponse = {
  serverTime: SERVER_TIME,
  stewards: ok([]),
  otherSessions: ok([]),
  health: ok([]),
};

type Route = (url: string) => unknown;

let calls: string[] = [];

function serve(route: Route) {
  calls = [];
  vi.stubGlobal("fetch", (url: string) => {
    calls.push(url);
    const body = route(url);
    return Promise.resolve(
      body instanceof Response ? body : new Response(JSON.stringify(body), { status: 200 }),
    );
  });
}

const defaultRoute =
  (
    log: (url: string) => ClockLogResponse | Response = () => ({
      serverTime: SERVER_TIME,
      log: ok({ entries: olderPage, nextBefore: null }),
    }),
  ) =>
  (url: string) => {
    if (url === "/api/clock") return clockBody();
    if (url === "/api/clock/triggers") return triggersBody;
    if (url.startsWith("/api/clock/trace/")) return traceBody;
    if (url.startsWith("/api/clock/log")) return log(url);
    if (url === "/api/fleet") return fleetBody;
    if (url === "/api/usage")
      return {
        serverTime: SERVER_TIME,
        totals: ok({
          since: SERVER_TIME,
          days: 0,
          homes: [],
          tokens: 0,
          cost: 0,
          costPartial: false,
          perDay: [],
          perHarness: [],
        }),
      };
    return new Response(JSON.stringify({ error: "not found" }), { status: 404 });
  };

beforeEach(() => {
  window.location.hash = "#clock";
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.location.hash = "";
});

const section = (name: string) => screen.getByRole("region", { name });

const rowParts = (row: Element) => ({
  title: row.querySelector(".ui-row-title")?.textContent,
  pills: [...row.querySelectorAll(".ui-pill")].map((pill) => pill.textContent),
  age: row.querySelector(".ui-row-age")?.textContent,
  meta: [...row.querySelectorAll(".ui-row-meta > span")].map((item) => item.textContent),
});

const rowsIn = (box: HTMLElement) => [...box.querySelectorAll(".ui-row")].map(rowParts);

describe("viewOf", () => {
  test("maps supported hashes and falls back to Home", () => {
    expect(viewOf("#clock")).toBe("clock");
    expect(viewOf("#usage")).toBe("usage");
    expect(viewOf("#fleet")).toBe("fleet");
    expect(viewOf("#home")).toBe("home");
    expect(viewOf("")).toBe("home");
    expect(viewOf("#other")).toBe("home");
  });
});

describe("Clock view navigation", () => {
  test("polls clock, usage and the todo sources on #clock and marks the Clock link current", async () => {
    serve(defaultRoute());
    render(<App />);
    await screen.findByText("slimemold 0.2.0 (abc1234)");
    expect(calls.toSorted()).toEqual([
      "/api/clock",
      "/api/clock/triggers",
      "/api/limits",
      "/api/pulls",
      "/api/usage",
      "/api/work",
    ]);
    expect(screen.getByRole("link", { name: "Clock" }).getAttribute("aria-current")).toBe("page");
  });

  test("switches to the fleet view when the hash changes", async () => {
    serve(defaultRoute());
    render(<App />);
    await screen.findByText("slimemold 0.2.0 (abc1234)");
    await act(async () => {
      window.location.hash = "#fleet";
      window.dispatchEvent(new HashChangeEvent("hashchange"));
    });
    expect(await screen.findByRole("region", { name: "Agents" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Fleet" }).getAttribute("aria-current")).toBe("page");
  });

  test("polls the clock and triggers every 30 s", async () => {
    vi.useFakeTimers();
    try {
      serve(defaultRoute());
      render(<App />);
      await act(async () => {});
      await act(async () => {
        await vi.advanceTimersByTimeAsync(60_000);
      });
      expect(calls.filter((u) => u === "/api/clock")).toHaveLength(3);
      expect(calls.filter((u) => u === "/api/clock/triggers")).toHaveLength(3);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("Clock health panel", () => {
  test("shows each job's state, ages and slots", async () => {
    serve(defaultRoute());
    render(<App />);
    await screen.findByText("slimemold 0.2.0 (abc1234)");
    const card = section("Jobs");
    expect(rowsIn(card)).toEqual([
      {
        title: "tick",
        pills: ["Unhealthy"],
        age: "ran 2 min ago",
        meta: ["last success 1 h ago"],
      },
    ]);
    expect(card.querySelector(".ui-row-extra")?.textContent).toBe("last run failed");
    expect(card.querySelector("details")?.open).toBe(true);
    const value = (term: string) => within(card).getByText(term).nextElementSibling?.textContent;
    expect(value("Last error")).toBe("exit 1, 2 min ago");
    expect(value("Launchd exit")).toBe("1");
    expect(value("Failed (24 h)")).toBe("1");
    expect(value("Missed slots")).toBe("2, newest 10 min ago");
    expect(value("History gaps")).toBe("—");
  });

  test("lists failed self-checks with their messages and folds the passed ones", async () => {
    serve(defaultRoute());
    render(<App />);
    await screen.findByText("slimemold 0.2.0 (abc1234)");
    const card = section("Self-check");
    expect(rowsIn(card).map(({ title, pills }) => [title, ...pills])).toEqual([
      ["store_opens", "Failed"],
      ["binary_starts", "Passed"],
    ]);
    const folded = within(card).getByText("1 passed").closest("details");
    expect(folded?.open).toBe(false);
    expect(folded && rowsIn(folded).map(({ title }) => title)).toEqual(["binary_starts"]);
    expect(within(card).getByText("store missing").closest("details")).toBeNull();
  });

  test("summarises problems in the header and leaves unreported leftovers unknown", async () => {
    serve(defaultRoute());
    render(<App />);
    await screen.findByText("slimemold 0.2.0 (abc1234)");
    const stat = (label: string) =>
      screen.getByText(label, { selector: ".ui-stat-label" }).previousElementSibling?.textContent;
    expect([stat("Unhealthy jobs"), stat("Failed self-checks"), stat("Leftover sessions")]).toEqual(
      ["1", "1", "—Not reported in full"],
    );
  });
});

const finding = (fields: Partial<LeftoverFinding> & Pick<LeftoverFinding, "id">) => ({
  agent: "alpha",
  harness: "pi",
  launchId: "launch-1",
  sessionId: "sess-1",
  reason: "duplicate",
  processes: [{ pid: 2143, startedAt: T - 300 }],
  ...fields,
});

const reported = (
  fields: Partial<Extract<LeftoverSessions, { state: "reported" }>>,
): LeftoverSessions => ({
  state: "reported",
  status: "ok",
  issues: [],
  findings: [],
  unreadableFindings: 0,
  ...fields,
});

async function renderLeftovers(leftoverSessions: LeftoverSessions | undefined) {
  const body = clockBody();
  if (!body.health.ok) throw new Error("expected a health result");
  const { leftoverSessions: _, ...rest } = body.health.data;
  const data = leftoverSessions === undefined ? rest : { ...rest, leftoverSessions };
  const health = { ...body.health, data };
  serve((url) => (url === "/api/clock" ? { ...body, health } : defaultRoute()(url)));
  render(<App />);
  await screen.findByText("slimemold 0.2.0 (abc1234)");
  const cardBody = section("Leftover sessions").querySelector(".ui-card-body");
  return [...(cardBody?.children ?? [])];
}

const texts = (nodes: Element[]) => nodes.map((node) => node.textContent);

describe("Leftover sessions", () => {
  test("an older slimemold that omits the object says it was not reported", async () => {
    const block = await renderLeftovers({ state: "absent" });
    expect(texts(block)).toEqual(["Not reported by this slimemold version."]);
  });

  test("a 0.3.0 server response without the field keeps every clock panel", async () => {
    const block = await renderLeftovers(undefined);
    expect(texts(block)).toEqual(["Not reported by this Lightbooth server."]);
    expect(within(section("Jobs")).getByText("last run failed")).toBeTruthy();
    expect(rowsIn(section("Self-check"))).toHaveLength(2);
    expect(rowsIn(section("Agents")).map(({ title }) => title)).toEqual(["alpha"]);
    expect(rowsIn(section("Recent runs"))).toHaveLength(2);
  });

  test("an ok inventory with no findings is the only clear verdict", async () => {
    const block = await renderLeftovers(reported({}));
    expect(texts(block)).toEqual(["No leftovers observed."]);
    expect(block[0]?.querySelector("svg")?.dataset.icon).toBe("tick");
  });

  test("an unavailable inventory shows its issues as a coverage gap, not a clear verdict", async () => {
    const block = await renderLeftovers(
      reported({ status: "unavailable", issues: ["launch_records_unavailable"] }),
    );
    expect(texts(block)).toEqual([
      "Coverage gap: inventory unavailable (launch records unavailable)",
      "No verified leftovers, but coverage is incomplete.",
    ]);
  });

  test("a partial inventory shows its gap, new issue codes and its verified findings", async () => {
    const block = await renderLeftovers(
      reported({
        status: "partial",
        issues: ["snapshot_changed", "example_future_code"],
        findings: [finding({ id: "f1", reason: "ended", sessionId: null })],
      }),
    );
    expect(block[0]?.textContent).toBe(
      "Coverage gap: inventory partial (snapshot changed, example future code)",
    );
    const items = within(block[1] as HTMLElement).getAllByRole("listitem");
    expect(items).toHaveLength(1);
    const value = (term: string) =>
      within(items[0] as HTMLElement).getByText(term).nextElementSibling?.textContent;
    expect(rowParts(items[0] as HTMLElement)).toMatchObject({
      title: "alpha",
      pills: ["Ended"],
      meta: ["pi", "the native process exited, another is still live"],
    });
    expect(value("Launch")).toBe("launch-1");
    expect(value("Session")).toBe("—");
    expect(value("Processes")).toBe("pid 2143 started 5 min ago");
  });

  test("ok findings list each launch; an unknown reason or status shows as given", async () => {
    const block = await renderLeftovers(
      reported({
        status: "example-status",
        findings: [
          finding({ id: "f1" }),
          finding({
            id: "f2",
            agent: "beta",
            harness: "codex",
            reason: "example-reason",
            processes: [
              { pid: 1, startedAt: T - 60 },
              { pid: 2, startedAt: T - 120 },
            ],
          }),
        ],
      }),
    );
    expect(block[0]?.textContent).toBe("Coverage gap: inventory example-status");
    const items = within(block[1] as HTMLElement).getAllByRole("listitem");
    expect(items.map(rowParts).map(({ title, pills, meta }) => [title, ...pills, ...meta])).toEqual(
      [
        ["alpha", "Duplicate", "pi", "another launch holds the live binding"],
        ["beta", "Example-reason", "codex"],
      ],
    );
    expect(
      within(items[1] as HTMLElement).getByText("Processes").nextElementSibling?.textContent,
    ).toBe("pid 1 started 1 min ago, pid 2 started 2 min ago");
  });

  test("unreadable findings in an ok inventory are a coverage gap", async () => {
    const block = await renderLeftovers(reported({ unreadableFindings: 2 }));
    expect(texts(block)).toEqual([
      "Coverage gap: inventory ok (2 findings unreadable)",
      "No verified leftovers, but coverage is incomplete.",
    ]);
  });

  test("an unreadable report is a coverage gap", async () => {
    const block = await renderLeftovers({ state: "unreadable" });
    expect(texts(block)).toEqual(["Coverage gap: the leftover-session report could not be read."]);
  });
});

test("the header leaves leftovers unknown while an issue limits the inventory", async () => {
  await renderLeftovers(reported({ issues: ["example_issue"] }));
  const label = screen.getByText("Leftover sessions", { selector: ".ui-stat-label" });
  expect(label.previousElementSibling?.textContent).toBe("—Not reported in full");
});

describe("Agents and triggers", () => {
  test("shows an unknown phase and the status warning", async () => {
    serve(defaultRoute());
    render(<App />);
    await screen.findByRole("region", { name: "Agents" });
    const box = section("Agents");
    expect(rowsIn(box)[0]).toEqual({
      title: "alpha",
      pills: ["Phase unknown"],
      age: "5 min ago",
      meta: ["slot:alpha__1"],
    });
    expect(within(box).getByText("live inventory unavailable")).toBeTruthy();
  });

  test("lists triggers newest first and opens a trace with its actions and links", async () => {
    serve(defaultRoute());
    render(<App />);
    const card = await screen.findByRole("region", { name: "Recent triggers" });
    expect(rowsIn(card)).toEqual([
      {
        title: "clock → alpha",
        pills: [],
        age: clockTime(unixIso(T - 100)),
        meta: ["idle", "1 action"],
      },
      {
        title: "clock → alpha",
        pills: [],
        age: clockTime(unixIso(T - 300)),
        meta: ["schedule", "2 actions"],
      },
    ]);
    fireEvent.click(within(card).getByText("schedule"));
    const heading = await within(card).findByRole("heading", { name: "Actions 2" });
    expect(calls).toContain("/api/clock/trace/slot%3Aalpha__1");
    const actions = within(heading.parentElement as HTMLElement).getAllByRole("listitem");
    expect(actions.map(rowParts).map(({ title, pills }) => [title, ...pills])).toEqual([
      ["phase", "Pending"],
      ["restart", "OK"],
    ]);
    expect(within(actions[0] as HTMLElement).getByText("bh_example_0001")).toBeTruthy();
    const value = (term: string) => within(card).getByText(term).nextElementSibling?.textContent;
    expect(value("Bellhop sessions")).toBe("sess-0002");
    expect(value("Bellhop messages")).toBe("unavailable");
    expect(value("Callboard messages")).toBe("none");
  });

  test("keeps one trace open at a time", async () => {
    serve(defaultRoute());
    render(<App />);
    const card = await screen.findByRole("region", { name: "Recent triggers" });
    fireEvent.click(within(card).getByText("schedule"));
    await within(card).findByText("Bellhop sessions");
    fireEvent.click(within(card).getByText("idle"));
    await waitFor(() =>
      expect(
        [...card.querySelectorAll<HTMLDetailsElement>(".ui-row > details")].map(({ open }) => open),
      ).toEqual([true, false]),
    );
  });

  test("an open trigger stays in view when the list is short again", async () => {
    render(<ClockView client={fixtureClient("long")} localNow={0} />);
    const card = await screen.findByRole("region", { name: "Recent triggers" });
    fireEvent.click(within(card).getByRole("button", { name: "Show 30 more" }));
    const row = card.querySelectorAll<HTMLDetailsElement>(".ui-row > details")[14];
    if (!row) throw new Error("missing fixture");
    fireEvent.click(row.querySelector("summary") as HTMLElement);
    await within(card).findByText("Bellhop sessions");
    fireEvent.click(within(card).getByRole("button", { name: "Show fewer" }));
    expect(card.contains(row)).toBe(true);
    expect(within(card).getByRole("button", { name: "Show 25 more" })).toBeTruthy();
  });

  test("a failed trigger source is an error in both cards that read it", async () => {
    const client = fixtureClient("populated");
    const response = await client.clockTriggers(new AbortController().signal);
    const failed: Client = {
      ...client,
      clockTriggers: async () => ({
        ...response,
        triggers: {
          ok: false,
          warnings: [],
          error: { source: "slimemold", command: "example-read", message: "boom", code: "failed" },
        } as unknown as typeof response.triggers,
      }),
    };
    render(<ClockView client={failed} localNow={0} />);
    const alerts = await screen.findAllByRole("alert");
    expect(alerts.map((alert) => alert.closest("section"))).toEqual([
      section("Recent triggers"),
      section("Agents"),
    ]);
  });

  test("shows a 404 for a trace the server no longer knows", async () => {
    serve((url) =>
      url.startsWith("/api/clock/trace/")
        ? new Response(JSON.stringify({ error: "trigger not found" }), { status: 404 })
        : defaultRoute()(url),
    );
    render(<App />);
    const card = await screen.findByRole("region", { name: "Recent triggers" });
    fireEvent.click(within(card).getByText("idle"));
    const alert = await within(card).findByRole("alert");
    expect(within(alert).getByText("Trace data unavailable")).toBeTruthy();
    expect(within(alert).getByText("404: trigger not found")).toBeTruthy();
  });
});

describe("Runs and pause holds", () => {
  test("shows an unavailable start check as a hold", async () => {
    serve(defaultRoute());
    render(<App />);
    expect(
      await screen.findByText("Start check unavailable, starts held: policy store locked"),
    ).toBeTruthy();
  });

  test("groups runs and marks a missing start or finish", async () => {
    serve(defaultRoute());
    render(<App />);
    await screen.findByText("Recent runs");
    expect(rowsIn(section("Recent runs"))).toEqual([
      {
        title: "Unknown job",
        pills: ["OK"],
        age: "4.2 s",
        meta: ["started —", `finished ${clockTime(unixIso(T - 60))}`, "exit 0"],
      },
      {
        title: "tick",
        pills: [],
        age: "—",
        meta: [`started ${clockTime(unixIso(T - 120))}`, "no finish observed", "exit —"],
      },
    ]);
  });

  test("lists pause holds with their decision and detail", async () => {
    serve(defaultRoute());
    render(<App />);
    await screen.findByText("Pause holds");
    expect(rowsIn(section("Pause holds"))).toEqual([
      {
        title: "nudge",
        pills: [],
        age: clockTime(unixIso(T - 180)),
        meta: ["unavailable", "policy store locked"],
      },
    ]);
  });

  test("loads older entries with the first page's cursor and completes a run across pages", async () => {
    serve(defaultRoute());
    render(<App />);
    fireEvent.click(await screen.findByRole("button", { name: "Load older" }));
    await screen.findByText("No older log entries.");
    expect(calls).toContain("/api/clock/log?before=event%3A8");
    expect(rowsIn(section("Recent runs"))).toEqual([
      {
        title: "tick",
        pills: [],
        age: "—",
        meta: [`started ${clockTime(unixIso(T - 120))}`, "no finish observed", "exit —"],
      },
      {
        title: "nudge",
        pills: ["OK"],
        age: "4.2 s",
        meta: [
          `started ${clockTime(unixIso(T - 600))}`,
          `finished ${clockTime(unixIso(T - 60))}`,
          "exit 0",
        ],
      },
    ]);
  });

  test("waits for a fresh first page after a pruned cursor, then loads from its cursor", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      let first: ClockResponse["log"] = ok({ entries: firstPage, nextBefore: "event:8" });
      const invalid: ClockLogResponse = {
        serverTime: SERVER_TIME,
        log: {
          ok: false,
          error: {
            source: "slimemold",
            command: "slimemold log",
            message: "cursor no longer valid",
            code: "invalid_cursor",
          },
          fetchedAt: SERVER_TIME,
          warnings: [],
        },
      };
      const route = defaultRoute((url) =>
        url.endsWith("event%3A8")
          ? invalid
          : { serverTime: SERVER_TIME, log: ok({ entries: olderPage, nextBefore: null }) },
      );
      serve((url) => (url === "/api/clock" ? clockBody({ log: first }) : route(url)));
      render(<App />);
      fireEvent.click(await screen.findByRole("button", { name: "Load older" }));
      fireEvent.click(await screen.findByRole("button", { name: "Refresh from the first page" }));
      expect(await screen.findByText("Waiting for a fresh first page.")).toBeTruthy();
      first = {
        ...ok({ entries: firstPage, nextBefore: "event:8" }),
        stale: { source: "slimemold", command: "slimemold log", message: "refresh failed" },
      };
      await act(async () => {
        await vi.advanceTimersByTimeAsync(30_000);
      });
      expect(screen.getByText("Waiting for a fresh first page.")).toBeTruthy();
      first = ok({ entries: firstPage, nextBefore: "event:9" });
      await act(async () => {
        await vi.advanceTimersByTimeAsync(30_000);
      });
      fireEvent.click(await screen.findByRole("button", { name: "Load older" }));
      await screen.findByText("No older log entries.");
      expect(calls.filter((u) => u.startsWith("/api/clock/log"))).toEqual([
        "/api/clock/log?before=event%3A8",
        "/api/clock/log?before=event%3A9",
      ]);
    } finally {
      vi.useRealTimers();
    }
  });

  test("starts over when a new first page no longer meets the loaded entries", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      let first = ok({ entries: firstPage, nextBefore: "event:8" });
      const route = defaultRoute();
      serve((url) => (url === "/api/clock" ? clockBody({ log: first }) : route(url)));
      render(<App />);
      fireEvent.click(await screen.findByRole("button", { name: "Load older" }));
      await screen.findByText("No older log entries.");
      first = ok({
        entries: [
          entry({
            id: "event:40",
            at: T - 30,
            runId: "run-z",
            action: "run-start",
            outcome: "started",
            job: "late",
          }),
        ],
        nextBefore: "event:40",
      });
      await act(async () => {
        await vi.advanceTimersByTimeAsync(30_000);
      });
      expect(await screen.findByRole("button", { name: "Load older" })).toBeTruthy();
      expect(rowsIn(section("Recent runs")).map(({ title }) => title)).toEqual(["late"]);
    } finally {
      vi.useRealTimers();
    }
  });

  test("shows an older page's warnings and staleness beside its entries", async () => {
    serve(
      defaultRoute(() => ({
        serverTime: SERVER_TIME,
        log: {
          ...ok({ entries: olderPage, nextBefore: null }, ["1 slimemold records skipped"]),
          stale: { source: "slimemold", command: "slimemold log", message: "store busy" },
        },
      })),
    );
    render(<App />);
    fireEvent.click(await screen.findByRole("button", { name: "Load older" }));
    expect(await screen.findByText("1 slimemold records skipped")).toBeTruthy();
    const card = within(section("Recent runs"));
    expect(card.getByText(/^Older log data stale since .+/)).toBeTruthy();
    expect(card.getByText("slimemold log")).toBeTruthy();
    expect(card.getByText("store busy")).toBeTruthy();
  });

  test("offers a retry when loading older entries fails", async () => {
    serve(
      defaultRoute(
        () => new Response(JSON.stringify({ error: "internal error" }), { status: 500 }),
      ),
    );
    render(<App />);
    fireEvent.click(await screen.findByRole("button", { name: "Load older" }));
    expect(await screen.findByText("500: internal error")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Retry" })).toBeTruthy();
  });
});
