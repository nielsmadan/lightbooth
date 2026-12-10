// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, test } from "vitest";
import type {
  FleetResponse,
  QuotaWindow,
  SessionView,
  Sourced,
  StewardView,
  UsageResponse,
} from "../../src/shared/api";
import { Alive, StewardCard } from "../../src/web/Alive";
import { Tokens } from "../../src/web/Tokens";

afterEach(cleanup);

const NOW = Date.parse("2026-01-01T12:00:00Z");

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

const ok = <T,>(data: T) => ({
  ok: true as const,
  data,
  fetchedAt: "2026-01-01T11:59:00Z",
  warnings: [] as string[],
  stale: null,
});

function fleetWith(stewards: Sourced<StewardView[]>): FleetResponse {
  return {
    serverTime: "2026-01-01T12:00:00Z",
    stewards,
    otherSessions: ok([]),
    health: ok([]),
  };
}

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
});

describe("source parts", () => {
  test("renders the failing command for an error part", () => {
    const part: Sourced<StewardView[]> = {
      ok: false,
      error: { source: "bellhop", command: "bellhop agents", message: "boom" },
      fetchedAt: "2026-01-01T12:00:00Z",
      warnings: [],
    };
    render(<Alive fleet={fleetWith(part)} now={NOW} />);
    const alert = screen.getByRole("alert");
    expect(within(alert).getByText("bellhop agents")).toBeTruthy();
    expect(within(alert).getByText("boom")).toBeTruthy();
  });

  test("renders the stale note over the last data", () => {
    const part: Sourced<StewardView[]> = {
      ...ok([steward]),
      stale: { source: "bellhop", command: "bellhop agents", message: "timed out" },
    };
    render(<Alive fleet={fleetWith(part)} now={NOW} />);
    expect(screen.getByText(/stale since 1 min ago/)).toBeTruthy();
    expect(screen.getByText("alpha")).toBeTruthy();
  });

  test("renders warnings", () => {
    const part: Sourced<StewardView[]> = { ...ok([steward]), warnings: ["slow source"] };
    render(<Alive fleet={fleetWith(part)} now={NOW} />);
    expect(screen.getByText("slow source")).toBeTruthy();
  });
});

describe("tokens section", () => {
  const quota: QuotaWindow = {
    provider: "provider-a",
    window: "5h",
    usedPercent: 42,
    windowMinutes: 300,
    resetsAt: "2026-01-01T14:00:00Z",
    asOf: "2026-01-01T11:59:00Z",
    planType: null,
  };
  const usage: UsageResponse = {
    serverTime: "2026-01-01T12:00:00Z",
    totals: ok({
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
      perSource: [{ source: "claude", tokens: 6000, cost: 1.5, costPartial: true }],
    }),
    quotas: ok([quota]),
  };

  test("renders per-day rows in order, the partial marker and a quota percentage", () => {
    render(<Tokens usage={usage} now={NOW} />);
    const days = document.querySelectorAll(".days .label");
    expect([...days].map((d) => d.textContent)).toEqual(["2025-12-30", "2025-12-31", "2026-01-01"]);
    expect(screen.getByText("partial")).toBeTruthy();
    expect(screen.getByText("42%")).toBeTruthy();
    expect(screen.getByText("resets in 2 h")).toBeTruthy();
  });
});
