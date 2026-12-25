// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, test } from "vitest";
import type { AccountLimits, LimitWindow } from "../../src/shared/api";
import { Limits, LimitsSummary } from "../../src/web/Limits";
import { usedTone, windowState, worstFirst } from "../../src/web/limitRows";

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
