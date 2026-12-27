// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, test } from "vitest";
import { Screen } from "../../src/web/stories/Screen";
import type { UsageState } from "../../src/web/stories/usageFixtures";

afterEach(cleanup);

const show = async (usage: UsageState) => {
  render(<Screen view="usage" state="populated" usage={usage} />);
  await waitFor(() => expect(screen.queryByText("Loading...")).toBeNull());
  return within(screen.getByRole("region", { name: "Daily tokens" }));
};
const card = (name: string) => within(screen.getByRole("region", { name }));
const statValue = (label: string) => screen.getByText(label).previousElementSibling?.textContent;

describe("daily tokens", () => {
  test("starts with seven days and follows the period control", async () => {
    const tokens = await show("month");
    const headline = card("Implementation");
    expect(headline.getByRole("button", { name: "7 days" }).getAttribute("aria-pressed")).toBe(
      "true",
    );
    expect(tokens.getAllByRole("button", { name: / tokens$/ })).toHaveLength(7);
    fireEvent.click(headline.getByRole("button", { name: "30 days" }));
    expect(tokens.getAllByRole("button", { name: / tokens$/ })).toHaveLength(30);
    expect(screen.getByText("Tokens in 30 days")).toBeTruthy();
  });

  test("shows one day as one bar and offers no longer period", async () => {
    const tokens = await show("one-day");
    expect(tokens.getByRole("img", { name: /^Dec 31: [\d,]+ tokens$/ })).toBeTruthy();
    expect(card("Implementation").queryByRole("button", { name: "7 days" })).toBeNull();
  });

  test("reads out the day under the pointer and moves with the arrow keys", async () => {
    const tokens = await show("ok");
    const day = (name: RegExp) => tokens.getByRole("button", { name });
    fireEvent.pointerEnter(day(/^Dec 27:/));
    expect(tokens.getByText(/^Dec 27:/, { selector: "p" })).toBeTruthy();
    day(/^Dec 27:/).focus();
    fireEvent.keyDown(day(/^Dec 27:/), { key: "ArrowRight" });
    expect(document.activeElement).toBe(day(/^Dec 28:/));
  });

  test("shows a stale report with its figures and a Stale pill", async () => {
    await show("stale");
    expect(card("Implementation").getByText("Stale")).toBeTruthy();
    expect(statValue("Tokens on 6 counted days")).toMatch(/B/);
  });

  test.each(["missing", "paused", "unconfigured", "unreadable", "source-error"] as const)(
    "shows no figures when the report is %s",
    async (usage) => {
      const tokens = await show(usage);
      expect(
        tokens.getByText(/^(Missing|Paused|Not set up|Unreadable|Slime Mold data unavailable)$/),
      ).toBeTruthy();
      expect(statValue("Tokens")).toBe("—Not known");
      expect(screen.queryByRole("region", { name: "By agent" })).toBeNull();
    },
  );
});

test("shows no zeros when the period has no figures", async () => {
  const tokens = await show("no-figures");
  expect(tokens.getByText("No figures for this period.")).toBeTruthy();
  expect(statValue("Tokens on the last day")).toBe("—Not known");
  expect(screen.getByRole("region", { name: "By agent" }).textContent).toMatch(
    /By agent —No figures for this period\./,
  );
  expect(card("By model").getByText("No figures for this period.")).toBeTruthy();
  expect(tokens.queryByText("Cache read", { selector: "span" })).toBeNull();
});

test("names the unattributed rest and the unknown model", async () => {
  await show("ok");
  const rest = card("By agent").getByText("Not attributed").closest("li");
  expect(rest?.textContent).toContain("matches to no single agent");
  expect(card("By model").getByText("Unknown model")).toBeTruthy();
});

test("says per harness what was not counted and how many sessions were left out", async () => {
  await show("one-day");
  const rows = card("Coverage")
    .getAllByRole("listitem")
    .map((row) => row.textContent);
  expect(rows).toEqual([
    "AntigravitySome replies have no figures",
    "Claude CodeComplete2 sessions left out",
    "CodexFormat not readable yet15 sessions left out",
    "PiCompletesome sessions left out",
  ]);
  cleanup();
  await show("partial");
  expect(card("Coverage").getByText("up to 15 sessions a day left out")).toBeTruthy();
  expect(card("Coverage").getAllByText("7 of 7 days affected")).toHaveLength(2);
});

describe("implementation headline, groups, and cost honesty", () => {
  test("leads with implementation share of spend, group table, per-day trend, and cost in agent/model cards", async () => {
    await show("ok");
    const headline = card("Implementation");
    expect(
      headline.getByText(/of spend on implementation in 7 days · estimate at list prices/),
    ).toBeTruthy();
    expect(headline.getByText("Implementation share by day (cost)")).toBeTruthy();

    const groups = card("By group");
    const names = groups.getAllByRole("rowheader").map((el) => el.textContent);
    expect(names).toEqual([
      "Spores (implementation)",
      "Example-group",
      "Example-monitors",
      "Not attributed",
    ]);

    expect(card("By agent").getByText(/Estimate at list prices\./)).toBeTruthy();
    expect(card("By model").getByText("Estimate at list prices.")).toBeTruthy();
  });

  test("marks partial cost as at least, names unpriced tokens, and shows no price for unpriced groups", async () => {
    await show("partial-cost");
    const headline = card("Implementation");
    expect(headline.getAllByText(/at least \$/)).not.toHaveLength(0);
    expect(headline.getByText(/tokens have no price\./)).toBeTruthy();

    const groups = card("By group");
    const monitorsRow = groups.getByRole("rowheader", { name: "Example-monitors" }).closest("tr");
    expect(monitorsRow?.textContent).toContain("no price");
  });

  test("shows not available yet and no prices yet when group is missing (old build)", async () => {
    await show("no-groups");
    const headline = card("Implementation");
    expect(headline.getByText("Cost: no prices yet")).toBeTruthy();
    expect(headline.getByText("Group split not available yet.")).toBeTruthy();
    expect(card("By group").getByText("Group split not available yet.")).toBeTruthy();
  });

  test("falls back to token shares when groups exist but all costs are null", async () => {
    await show("no-cost");
    const headline = card("Implementation");
    expect(headline.getByText(/of tokens on implementation in 7 days/)).toBeTruthy();
    expect(headline.getByText("Cost: no prices yet")).toBeTruthy();
    expect(headline.getByText("Implementation share by day (tokens)")).toBeTruthy();
    expect(card("By group").getByText("No prices yet.")).toBeTruthy();
    expect(card("By model").queryByText("Estimate at list prices.")).toBeNull();
  });

  test("marks missed days as gaps in the per-day implementation trend", async () => {
    await show("gap");
    const headline = card("Implementation");
    expect(headline.getByRole("button", { name: /^Dec 28: no report$/ })).toBeTruthy();
  });

  test("marks token-fallback days distinctly when a trend mixes priced and unpriced days", async () => {
    const { AppScreen } = await import("../../src/web/App");
    const { fixtureClient } = await import("../../src/web/stories/fixtures");
    const client = fixtureClient("populated", "ok", "ok");
    const base = await client.usage(new AbortController().signal);
    if (base.off || !base.report.ok) throw new Error("expected usage report");
    const mixedRows = base.report.data.rows.map((r) =>
      r.day === "2025-12-30" ? { ...r, cost: null } : r,
    );
    const mixed = {
      ...base,
      report: { ...base.report, data: { ...base.report.data, rows: mixedRows } },
    };
    render(
      <AppScreen client={{ ...client, usage: async () => mixed }} view="usage" localNow={0} />,
    );
    await waitFor(() => expect(screen.queryByText("Loading...")).toBeNull());
    const headline = card("Implementation");
    expect(
      headline.getByText("Implementation share by day (cost; tokens where unpriced)"),
    ).toBeTruthy();
    expect(
      headline.getByText("Outlined bars show token share on days without prices."),
    ).toBeTruthy();
    const fallbackBtn = headline.getByRole("button", {
      name: /^Dec 30: \d+% of tokens \(tokens — no prices\)$/,
    });
    expect(fallbackBtn.querySelector("[data-fallback]")).toBeTruthy();
  });

  test("bars in By agent and By model match cost share when priced, omit unpriced rows, and use token share when unpriced", async () => {
    await show("partial-cost");
    const agents = card("By agent");
    expect(agents.getAllByRole("meter", { name: /: share of spend$/ }).length).toBeGreaterThan(0);
    expect(agents.queryByRole("meter", { name: /: share of tokens$/ })).toBeNull();
    const unpricedAgent = agents.getByText("example-lead").closest("li");
    expect(unpricedAgent?.textContent).toContain("of tokens");
    expect(unpricedAgent?.querySelector("[role='meter']")).toBeNull();

    const models = card("By model");
    expect(models.getAllByRole("meter", { name: /: share of spend$/ }).length).toBeGreaterThan(0);
    expect(models.queryByRole("meter", { name: /: share of tokens$/ })).toBeNull();

    cleanup();
    await show("no-cost");
    expect(
      card("By agent").getAllByRole("meter", { name: /: share of tokens$/ }).length,
    ).toBeGreaterThan(0);
    expect(
      card("By model").getAllByRole("meter", { name: /: share of tokens$/ }).length,
    ).toBeGreaterThan(0);
  });
});
