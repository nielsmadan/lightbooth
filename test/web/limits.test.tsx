// @vitest-environment jsdom
import { act, cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, test } from "vitest";
import type {
  AccountLimits,
  LimitWindow,
  SubscriptionPace,
  WorkResponse,
} from "../../src/shared/api";
import { AppScreen } from "../../src/web/App";
import { formatRoom, Limits, LimitsSummary, WeeklyPace } from "../../src/web/Limits";
import { usedTone, windowState, worstFirst } from "../../src/web/limitRows";
import { fixtureClient } from "../../src/web/stories/fixtures";

const NOW = Date.parse("2026-01-01T12:00:00Z");
afterEach(cleanup);

const window = (over: Partial<LimitWindow> = {}): LimitWindow => ({
  key: "weekly",
  label: "Weekly",
  usedPercent: 40,
  durationMinutes: 10080,
  resetsAt: "2026-01-01T15:00:00Z",
  ...over,
});

const account = (over: Partial<AccountLimits> = {}): AccountLimits => ({
  label: "Claude Code",
  provider: "claude",
  status: "ok",
  stale: false,
  fetchedAt: "2026-01-01T11:55:00Z",
  windows: [window()],
  ...over,
});

const served = (accounts: AccountLimits[]) => ({
  serverTime: "2026-01-01T12:00:00Z",
  limits: {
    ok: true as const,
    data: accounts,
    fetchedAt: "2026-01-01T12:00:00Z",
    warnings: [],
    stale: null,
  },
});

const show = (...accounts: AccountLimits[]) =>
  render(<Limits limits={served(accounts)} now={NOW} />);

const row = () => within(screen.getByRole("listitem"));

describe("window rows", () => {
  test("show the used share, reset time and reading time", () => {
    show(account());
    expect(row().getByText("40%").dataset.tone).toBe("ok");
    expect(row().getByRole("meter").getAttribute("aria-valuenow")).toBe("40");
    expect(row().getByText(/^resets in 3 h · \S/)).toBeTruthy();
    expect(row().getByText("read 5 min ago")).toBeTruthy();
  });

  test("show an unknown share as a dash", () => {
    show(account({ windows: [window({ usedPercent: null })] }));
    expect(row().getByText("Used share not known").parentElement?.textContent).toContain("—");
    expect(row().queryByRole("meter")).toBeNull();
  });

  test("mark a stale figure and keep it with its reading time", () => {
    show(account({ stale: true }));
    expect(row().getByText("Stale").dataset.tone).toBe("warn");
    expect(row().getByText("40%")).toBeTruthy();
    expect(row().getByText("read 5 min ago")).toBeTruthy();
  });

  test("do not show the figure of an expired window", () => {
    show(account({ windows: [window({ resetsAt: "2026-01-01T11:00:00Z" })] }));
    expect(row().getByText("expired, reset 1 h ago")).toBeTruthy();
    expect(row().queryByText("40%")).toBeNull();
    expect(row().queryByRole("meter")).toBeNull();
  });
});

describe("accounts", () => {
  test("without data share one quiet line", () => {
    show(
      account(),
      account({ label: "Codex", provider: "codex", status: "not_configured", windows: [] }),
      account({ label: "Droid", provider: "droid", status: "uncached", windows: [] }),
    );
    expect(screen.getByText("No data: Codex, Droid")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  test("that cannot be read at all show as a source error", () => {
    const error = {
      source: "ringleader" as const,
      command: "rl usage limits --json",
      message: "ringleader could not read the accounts (list_unreadable)",
    };
    render(
      <Limits
        limits={{
          serverTime: "2026-01-01T12:00:00Z",
          limits: { ok: false, error, fetchedAt: "2026-01-01T12:00:00Z", warnings: [] },
        }}
        now={NOW}
      />,
    );
    expect(within(screen.getByRole("alert")).getByText("rl usage limits --json")).toBeTruthy();
  });

  test("say that limits are off", () => {
    render(<LimitsSummary limits={{ serverTime: "2026-01-01T12:00:00Z", off: true }} now={NOW} />);
    expect(screen.getByText("Limits are off")).toBeTruthy();
  });
});

test.each([
  [74, "ok"],
  [75, "warn"],
  [89, "warn"],
  [90, "bad"],
])("%i%% used has the %s tone", (percent, tone) => {
  expect(usedTone(percent)).toBe(tone);
});

test("a window that resets now is expired", () => {
  expect(windowState(window({ resetsAt: "2026-01-01T12:00:00Z" }), NOW)).toBe("expired");
});

test("Home lists the fullest current window first, then unknown, then expired", () => {
  const rows = worstFirst(
    [
      account({
        windows: [
          window({ key: "expired", usedPercent: 99, resetsAt: "2026-01-01T11:00:00Z" }),
          window({ key: "unknown", usedPercent: null }),
          window({ key: "low", usedPercent: 10 }),
        ],
      }),
      account({ label: "Antigravity", windows: [window({ key: "high", usedPercent: 80 })] }),
    ],
    NOW,
  );
  expect(rows.map(({ window }) => window.key)).toEqual(["high", "low", "unknown", "expired"]);
});

const EPOCH = NOW / 1000;

const pace = (over: Partial<SubscriptionPace> = {}): SubscriptionPace => ({
  subscription: "anthropic",
  level: "ok",
  known: true,
  used: 25,
  room: 3.571428571428573,
  resetsAt: EPOCH + 48 * 3600,
  fetchedAt: EPOCH - 300,
  fullUntil: null,
  pinnedUntil: null,
  ...over,
});

const workWith = (subscriptions: SubscriptionPace[] | null): WorkResponse => ({
  serverTime: "2026-01-01T12:00:00Z",
  work: {
    ok: true,
    data: {
      generatedAt: EPOCH,
      staleAfterDays: 5,
      sources: {},
      owners: [],
      unowned: {
        count: 0,
        counts: {
          inProgress: 0,
          blocked: 0,
          forMaintainer: 0,
          pulls: null,
          workers: null,
          stale: 0,
        },
        tasks: [],
      },
      waitingForMaintainer: null,
      projects: null,
      subscriptions,
    },
    fetchedAt: "2026-01-01T12:00:00Z",
    warnings: [],
    stale: null,
  },
});

describe("weekly pace", () => {
  test.each([
    ["ok", "OK", "ok"],
    ["slow", "Slow", "warn"],
    ["stop", "Stop", "bad"],
  ] as const)("renders level %s as %s with tone %s", (level, text, tone) => {
    render(<WeeklyPace work={workWith([pace({ level, room: 5.2 })])} now={NOW} />);
    expect(screen.getByText("Weekly pace")).toBeTruthy();
    expect(row().getByText(text).dataset.tone).toBe(tone);
    expect(row().getByText("5.2 pts under share")).toBeTruthy();
  });

  test("renders known: false as Unknown and never as OK, keeping pinned_until with level name", () => {
    const { rerender } = render(
      <WeeklyPace work={workWith([pace({ level: "ok", known: false, room: null })])} now={NOW} />,
    );
    expect(row().getByText("Unknown").dataset.tone).toBe("neutral");
    expect(row().queryByText("OK")).toBeNull();

    rerender(
      <WeeklyPace
        work={workWith([
          pace({
            level: "slow",
            known: false,
            room: null,
            pinnedUntil: EPOCH + 4 * 3600,
          }),
        ])}
        now={NOW}
      />,
    );
    expect(row().getByText("Unknown").dataset.tone).toBe("neutral");
    expect(row().queryByText("Slow")).toBeNull();
    expect(row().getByText(/^set to slow by hand until in 4 h · \S/)).toBeTruthy();
  });

  test("renders an unknown level as plain text with neutral styling", () => {
    render(<WeeklyPace work={workWith([pace({ level: "burst", room: 2.1 })])} now={NOW} />);
    expect(row().getByText("burst").dataset.tone).toBe("neutral");
  });

  test("renders positive, negative, zero and null room in plain words", () => {
    expect(formatRoom(-4.25)).toBe("4.3 pts over share");
    expect(formatRoom(-0.01)).toBe("on share");
    expect(formatRoom(3.571428571428573)).toBe("3.6 pts under share");

    const { rerender } = render(
      <WeeklyPace work={workWith([pace({ level: "ok", room: 3.6 })])} now={NOW} />,
    );
    expect(row().getByText("3.6 pts under share")).toBeTruthy();

    rerender(<WeeklyPace work={workWith([pace({ level: "stop", room: -2.4 })])} now={NOW} />);
    expect(row().getByText("2.4 pts over share")).toBeTruthy();

    rerender(<WeeklyPace work={workWith([pace({ level: "ok", room: 0 })])} now={NOW} />);
    expect(row().getByText("on share")).toBeTruthy();

    rerender(<WeeklyPace work={workWith([pace({ level: "slow", room: null })])} now={NOW} />);
    expect(row().getByText("Weekly room not known").parentElement?.textContent).toContain("—");
  });

  test("renders future full_until and pinned_until notes", () => {
    render(
      <WeeklyPace
        work={workWith([
          pace({
            level: "stop",
            fullUntil: EPOCH + 2 * 3600,
            pinnedUntil: EPOCH + 5 * 3600,
          }),
        ])}
        now={NOW}
      />,
    );
    expect(row().getByText(/^short window full until in 2 h · \S/)).toBeTruthy();
    expect(row().getByText(/^set to stop by hand until in 5 h · \S/)).toBeTruthy();
  });

  test("hides full_until and pinned_until once their time has passed", () => {
    const { rerender } = render(
      <WeeklyPace
        work={workWith([
          pace({
            level: "stop",
            fullUntil: EPOCH - 300,
            pinnedUntil: EPOCH - 60,
          }),
        ])}
        now={NOW}
      />,
    );
    expect(row().queryByText(/short window full until/)).toBeNull();
    expect(row().queryByText(/by hand until/)).toBeNull();

    rerender(
      <WeeklyPace
        work={workWith([
          pace({
            level: "stop",
            fullUntil: EPOCH,
            pinnedUntil: EPOCH,
          }),
        ])}
        now={NOW}
      />,
    );
    expect(row().queryByText(/short window full until/)).toBeNull();
    expect(row().queryByText(/by hand until/)).toBeNull();
  });

  test("renders nothing without error or heading when subscriptions are missing or empty", () => {
    const { container, rerender } = render(<WeeklyPace work={workWith(null)} now={NOW} />);
    expect(container.textContent).toBe("");
    expect(screen.queryByText("Weekly pace")).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();

    rerender(<WeeklyPace work={workWith([])} now={NOW} />);
    expect(container.textContent).toBe("");
    expect(screen.queryByText("Weekly pace")).toBeNull();
  });

  test.each([
    ["home", "Subscriptions"],
    ["usage", "Subscription limits"],
  ] as const)("shows weekly pace on %s when limits are off", async (view, cardName) => {
    const client = fixtureClient("populated", "off", "ok", "populated", "ok");
    render(<AppScreen client={client} view={view} localNow={0} />);
    await act(async () => {});
    const card = within(screen.getByRole("region", { name: cardName }));
    expect(card.getByText("Limits are off")).toBeTruthy();
    expect(card.getByText("Weekly pace")).toBeTruthy();
    expect(card.getByText("anthropic")).toBeTruthy();
    expect(card.getByText("14.2 pts under share")).toBeTruthy();
  });

  test.each([
    ["home", "Subscriptions"],
    ["usage", "Subscription limits"],
  ] as const)("keeps limits visible on %s when work fails", async (view, cardName) => {
    const client = fixtureClient("populated", "ok", "ok", "populated", "source-error");
    render(<AppScreen client={client} view={view} localNow={0} />);
    await act(async () => {});
    const card = within(screen.getByRole("region", { name: cardName }));
    expect(card.getByText(/93%/)).toBeTruthy();
    expect(card.queryByText("Weekly pace")).toBeNull();
  });
});
