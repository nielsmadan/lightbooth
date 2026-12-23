// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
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
        quotas: ok([]),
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

const section = (name: string) =>
  screen.getByRole("heading", { name, level: 2 }).closest("section") as HTMLElement;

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
    expect(await screen.findByRole("heading", { name: "Alive" })).toBeTruthy();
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
    const card = within(section("Clock health")).getByRole("article");
    expect(within(card).getByText("unhealthy")).toBeTruthy();
    expect(within(card).getByText("last run failed")).toBeTruthy();
    const value = (term: string) => within(card).getByText(term).nextElementSibling?.textContent;
    expect(value("last run")).toBe("2 min ago");
    expect(value("last success")).toBe("1 h ago");
    expect(value("last error")).toBe("exit 1 2 min ago");
    expect(value("launchd exit")).toBe("1");
    expect(value("failed (24 h)")).toBe("1");
    expect(value("missed slots")).toBe("2, newest 10 min ago");
    expect(value("history gaps")).toBe("-");
  });

  test("lists self-check results with their messages", async () => {
    serve(defaultRoute());
    render(<App />);
    await screen.findByText("slimemold 0.2.0 (abc1234)");
    const items = within(section("Clock health"))
      .getAllByRole("listitem")
      .map((li) => li.textContent);
    expect(items).toEqual(["passed binary_starts", "failed store_opens store missing"]);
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
  const heading = within(section("Clock health")).getByRole("heading", {
    name: "Leftover sessions",
  });
  const block = [];
  for (let node = heading.nextElementSibling; node && node.tagName !== "H3"; ) {
    block.push(node);
    node = node.nextElementSibling;
  }
  return block;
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
    const card = within(section("Clock health")).getByRole("article");
    expect(within(card).getByText("last run failed")).toBeTruthy();
    expect(within(section("Clock health")).getAllByRole("listitem")).toHaveLength(2);
    expect(
      within(section("Restarts and phases")).getByText("alpha", { selector: "td" }),
    ).toBeTruthy();
    expect(within(section("Runs and pause")).getAllByRole("row")).toHaveLength(3);
  });

  test("an ok inventory with no findings is the only clear verdict", async () => {
    const block = await renderLeftovers(reported({}));
    expect(texts(block)).toEqual(["No leftovers observed."]);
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
    expect(items[0]?.textContent).toContain(
      "alpha pi ended: the native process exited, another is still live",
    );
    expect(value("launch")).toBe("launch-1");
    expect(value("session")).toBe("unknown");
    expect(value("processes")).toBe("pid 2143 started 5 min ago");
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
    expect(items.map((item) => item.firstElementChild?.textContent)).toEqual([
      "alpha pi duplicate: another launch holds the live binding",
      "beta codex example-reason",
    ]);
    expect(
      within(items[1] as HTMLElement).getByText("processes").nextElementSibling?.textContent,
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

describe("Restarts and phases panel", () => {
  test("shows an unknown phase and the status warning", async () => {
    serve(defaultRoute());
    render(<App />);
    await screen.findByText("alpha", { selector: "td" });
    const box = section("Restarts and phases");
    const row = within(box)
      .getByText("alpha", { selector: "td" })
      .closest("tr") as HTMLTableRowElement;
    expect([...row.cells].map((c) => c.textContent)).toEqual([
      "alpha",
      "unknown",
      "slot:alpha__1",
      "5 min ago",
    ]);
    expect(within(box).getByText("live inventory unavailable")).toBeTruthy();
  });

  test("lists triggers newest first and opens a trace with its actions and links", async () => {
    serve(defaultRoute());
    render(<App />);
    const buttons = await screen.findAllByRole("button", { expanded: false });
    expect(buttons.map((b) => b.textContent)).toEqual([
      `${clockTime(unixIso(T - 100))} idle clock → alpha 1 action`,
      `${clockTime(unixIso(T - 300))} schedule clock → alpha 2 actions`,
    ]);
    fireEvent.click(buttons[1] as HTMLElement);
    await screen.findAllByText("sess-0002", { selector: "dd" });
    expect(calls).toContain("/api/clock/trace/slot%3Aalpha__1");
    const actions = screen
      .getAllByRole("listitem")
      .filter((li) => li.classList.contains("action-item"));
    expect(actions.map((li) => li.querySelector("strong")?.textContent)).toEqual([
      "phase",
      "restart",
    ]);
    expect(within(actions[0] as HTMLElement).getByText("bh_example_0001")).toBeTruthy();
    const links = document.querySelector("dl.links") as HTMLElement;
    const value = (term: string) => within(links).getByText(term).nextElementSibling?.textContent;
    expect(value("bellhop sessions")).toBe("sess-0002");
    expect(value("bellhop messages")).toBe("unavailable");
    expect(value("callboard messages")).toBe("none");
  });

  test("shows a 404 for a trace the server no longer knows", async () => {
    serve((url) =>
      url.startsWith("/api/clock/trace/")
        ? new Response(JSON.stringify({ error: "trigger not found" }), { status: 404 })
        : defaultRoute()(url),
    );
    render(<App />);
    const [first] = await screen.findAllByRole("button", { expanded: false });
    fireEvent.click(first as HTMLElement);
    expect((await screen.findByText("404: trigger not found")).getAttribute("role")).toBe("alert");
  });
});

describe("Runs and pause panel", () => {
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
    const rows = within(section("Runs and pause")).getAllByRole("row").slice(1);
    expect(
      rows.map((r) => [...(r as HTMLTableRowElement).cells].map((c) => c.textContent)),
    ).toEqual([
      ["unknown", "unknown", clockTime(unixIso(T - 60)), "4.2 s", "0", "ok"],
      ["tick", clockTime(unixIso(T - 120)), "no finish observed", "-", "-", "-"],
    ]);
  });

  test("lists pause holds with their decision and detail", async () => {
    serve(defaultRoute());
    render(<App />);
    await screen.findByText("Pause holds");
    const holds = section("Runs and pause").querySelector("ul.holds") as HTMLElement;
    expect(holds.textContent).toBe(
      `${clockTime(unixIso(T - 180))} nudge unavailable policy store locked`,
    );
  });

  test("loads older entries with the first page's cursor and completes a run across pages", async () => {
    serve(defaultRoute());
    render(<App />);
    fireEvent.click(await screen.findByRole("button", { name: "Load older" }));
    await screen.findByText("No older log entries.");
    expect(calls).toContain("/api/clock/log?before=event%3A8");
    const rows = within(section("Runs and pause")).getAllByRole("row").slice(1);
    expect(
      rows.map((r) => [...(r as HTMLTableRowElement).cells].map((c) => c.textContent)),
    ).toEqual([
      ["tick", clockTime(unixIso(T - 120)), "no finish observed", "-", "-", "-"],
      ["nudge", clockTime(unixIso(T - 600)), clockTime(unixIso(T - 60)), "4.2 s", "0", "ok"],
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
      const rows = within(section("Runs and pause")).getAllByRole("row").slice(1);
      expect(rows.map((r) => (r as HTMLTableRowElement).cells[0]?.textContent)).toEqual(["late"]);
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
    expect(section("Runs and pause").querySelector("p.stale")?.textContent).toMatch(
      /^older page stale since .+: slimemold log store busy$/,
    );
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
