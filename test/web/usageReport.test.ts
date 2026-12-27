import { describe, expect, test } from "vitest";
import { parseUsageReport } from "../../src/server/sources/slimemold";
import type { UsageReport } from "../../src/shared/api";
import { usageReportFor } from "../../src/web/stories/usageFixtures";
import {
  groupLabel,
  hasFigures,
  offeredPeriods,
  periodUsage,
  shownPeriod,
  totalOf,
} from "../../src/web/usageReport";
import { usageReportDocument } from "../usage-report-document";

const { report } = parseUsageReport(usageReportDocument);
const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);

describe("periods", () => {
  const withDays = (...days: string[]): UsageReport => ({ ...report, days });

  test("are offered only when they add days", () => {
    expect(offeredPeriods(withDays())).toEqual([]);
    expect(offeredPeriods(withDays("2026-12-09"))).toEqual([1]);
    expect(offeredPeriods(withDays("2026-12-08", "2026-12-09"))).toEqual([1, 7]);
    expect(offeredPeriods(withDays("2026-12-03", "2026-12-09"))).toEqual([1, 7]);
    expect(offeredPeriods(withDays("2026-12-02", "2026-12-09"))).toEqual([1, 7, 30]);
  });

  test("fall back to the longest one offered below the wanted one", () => {
    expect(shownPeriod([1], 7)).toBe(1);
    expect(shownPeriod([1, 7], 30)).toBe(7);
    expect(shownPeriod([1, 7, 30], 7)).toBe(7);
  });

  test("count calendar days and mark a missed day", () => {
    const { days } = periodUsage(withDays("2026-12-07", "2026-12-09"), 7);
    expect(days.map(({ day, state }) => [day, state])).toEqual([
      ["2026-12-07", "counted"],
      ["2026-12-08", "no-report"],
      ["2026-12-09", "counted"],
    ]);
  });
});

describe("a period", () => {
  test.each([1, 7, 30] as const)("of %i days totals exactly its rows", (period) => {
    const month = usageReportFor("month");
    const usage = periodUsage(month, period);
    const shown = month.days.slice(-period);
    const expected = sum(month.rows.filter(({ day }) => shown.includes(day)).map(totalOf));
    expect(usage.tokens).toBe(expected);
    expect(sum(usage.days.map(({ parts }) => totalOf(parts)))).toBe(expected);
    expect(sum(usage.agents.map(({ tokens }) => tokens))).toBe(expected);
    expect(sum(usage.models.map(({ tokens }) => tokens))).toBe(expected);
  });

  test("groups agents biggest first, with their projects and the unattributed rest", () => {
    expect(periodUsage(report, 7).agents).toEqual([
      {
        name: "alpha",
        tokens: 4096,
        cost: { amount: null, partial: true, unpricedTokens: 4096, partialRows: false },
        projects: [{ name: "example-project", tokens: 26 }],
      },
      {
        name: null,
        tokens: 10,
        cost: { amount: null, partial: true, unpricedTokens: 10, partialRows: false },
        projects: [],
      },
    ]);
  });

  test("groups models biggest first, with their harnesses", () => {
    expect(periodUsage(report, 7).models).toEqual([
      {
        name: "example-model-a",
        tokens: 4070,
        cost: { amount: null, partial: true, unpricedTokens: 4070, partialRows: false },
        harnesses: ["claude"],
      },
      {
        name: "example-model-b",
        tokens: 26,
        cost: { amount: null, partial: true, unpricedTokens: 26, partialRows: false },
        harnesses: ["codex"],
      },
      {
        name: null,
        tokens: 10,
        cost: { amount: null, partial: true, unpricedTokens: 10, partialRows: false },
        harnesses: ["claude"],
      },
    ]);
  });
});

describe("coverage of a period", () => {
  const entry = { day: "2026-12-09", harness: "pi", complete: true, reason: null };

  test("keeps the largest daily count of left-out sessions, and unknown as unknown", () => {
    const { coverage } = periodUsage(report, 7);
    expect(coverage.map(({ harness, excluded }) => [harness, excluded])).toEqual([
      ["claude", 2],
      ["codex", null],
    ]);
  });

  test("names the most serious reason and counts the affected days", () => {
    const coverage = [
      { ...entry, day: "2026-12-08", complete: false, reason: "missing_usage" },
      { ...entry, complete: false, reason: "malformed_record" },
    ].map((item) => ({ ...item, excludedSessions: 0 }));
    expect(periodUsage({ ...report, coverage }, 7).coverage).toEqual([
      {
        harness: "pi",
        reason: "malformed_record",
        complete: false,
        days: 2,
        incompleteDays: 2,
        excluded: 0,
      },
    ]);
  });

  test("a day without rows has no figures when a harness could not be read", () => {
    const day = (complete: boolean) =>
      periodUsage(
        {
          ...report,
          rows: [],
          coverage: [{ ...entry, complete, excludedSessions: 0 }],
        },
        1,
      ).days[0]?.state;
    expect(day(false)).toBe("no-figures");
    expect(day(true)).toBe("counted");
  });
});

test("only ok and stale reports have figures", () => {
  const shown = (
    ["ok", "stale", "missing", "paused", "unconfigured", "unreadable"] as const
  ).filter((state) => hasFigures(usageReportFor(state)));
  expect(shown).toEqual(["ok", "stale"]);
});

describe("groups, implementation share, and cost honesty", () => {
  const makeRow = (overrides: Partial<UsageReport["rows"][number]> = {}) => ({
    day: "2026-12-09",
    agent: "alpha",
    project: null,
    group: "example-group" as string | null | undefined,
    harness: "claude",
    model: "example-model-a",
    input: 100,
    output: 0,
    cacheRead: 0,
    cacheWrite: 0,
    cost: 10 as number | null,
    costPartial: false,
    ...overrides,
  });

  const makeReport = (rows: UsageReport["rows"], days = ["2026-12-09"]): UsageReport => ({
    ...report,
    days,
    rows,
    coverage: [],
  });

  test("computes implementation share by cost and by tokens and orders groups consistently", () => {
    const usage = periodUsage(
      makeReport([
        makeRow({ group: null, input: 100, cost: 5 }),
        makeRow({ group: "example-monitors", input: 50, cost: 2 }),
        makeRow({ group: "spore", input: 300, cost: 15 }),
        makeRow({ group: "example-group", input: 550, cost: 8 }),
      ]),
      7,
    );
    expect(usage.hasGroups).toBe(true);
    expect(usage.groups.map(({ group }) => group)).toEqual([
      "spore",
      "example-group",
      "example-monitors",
      null,
    ]);
    expect(usage.cost).toEqual({
      amount: 30,
      partial: false,
      unpricedTokens: 0,
      partialRows: false,
    });
    expect(usage.implementation.costShare).toBeCloseTo(0.5);
    expect(usage.implementation.tokenShare).toBeCloseTo(0.3);
  });

  test("never counts null cost as zero and records unpriced tokens", () => {
    const partial = periodUsage(
      makeReport([
        makeRow({ group: "spore", input: 400, cost: 20, costPartial: true }),
        makeRow({ group: "example-group", input: 600, cost: null }),
      ]),
      7,
    );
    expect(partial.cost).toEqual({
      amount: 20,
      partial: true,
      unpricedTokens: 600,
      partialRows: true,
    });
    const exampleGroup = partial.groups.find(({ group }) => group === "example-group");
    expect(exampleGroup?.cost.amount).toBeNull();

    const allNull = periodUsage(
      makeReport([
        makeRow({ group: "spore", input: 400, cost: null }),
        makeRow({ group: "example-group", input: 600, cost: null }),
      ]),
      7,
    );
    expect(allNull.cost.amount).toBeNull();
    expect(allNull.implementation.costShare).toBeNull();
    expect(allNull.implementation.tokenShare).toBeCloseTo(0.4);
  });

  test("distinguishes missing group (old build) from null group (Not attributed)", () => {
    const missingRow = makeRow({ cost: null });
    delete missingRow.group;
    const oldBuild = periodUsage(makeReport([missingRow]), 7);
    expect(oldBuild.hasGroups).toBe(false);
    expect(oldBuild.groups).toEqual([]);

    const nullGroup = periodUsage(makeReport([makeRow({ group: null, cost: 4 })]), 7);
    expect(nullGroup.hasGroups).toBe(true);
    expect(nullGroup.groups.map(({ group }) => group)).toEqual([null]);
  });

  test("formats group labels with spores named and null as Not attributed", () => {
    expect(groupLabel("spore")).toBe("Spores (implementation)");
    expect(groupLabel("example-group")).toBe("Example-group");
    expect(groupLabel(null)).toBe("Not attributed");
  });

  test("tracks per-day implementation share by cost, falling back to tokens, with gaps for missed days", () => {
    const usage = periodUsage(
      makeReport(
        [
          makeRow({ day: "2026-12-07", group: "spore", input: 200, cost: 6 }),
          makeRow({ day: "2026-12-07", group: "example-group", input: 800, cost: 4 }),
          makeRow({ day: "2026-12-09", group: "spore", input: 300, cost: null }),
          makeRow({ day: "2026-12-09", group: "example-group", input: 700, cost: null }),
        ],
        ["2026-12-07", "2026-12-09"],
      ),
      7,
    );
    expect(usage.implementation.byDay).toEqual([
      { day: "2026-12-07", state: "counted", basis: "cost", share: 0.6, partial: false },
      { day: "2026-12-08", state: "no-report", basis: null, share: null, partial: false },
      { day: "2026-12-09", state: "counted", basis: "tokens", share: 0.3, partial: false },
    ]);
  });

  test("orders agents and models by cost when costs are known, with unpriced rows last by tokens", () => {
    const usage = periodUsage(
      makeReport([
        makeRow({ agent: "alpha", model: "example-model-a", input: 500, cost: 10 }),
        makeRow({ agent: "beta", model: "example-model-b", input: 100, cost: 25 }),
        makeRow({ agent: null, model: null, input: 200, cost: 18 }),
        makeRow({ agent: "gamma", model: "example-model-c", input: 900, cost: null }),
        makeRow({ agent: "delta", model: "example-model-d", input: 1200, cost: null }),
      ]),
      7,
    );
    expect(usage.agents.map(({ name }) => name)).toEqual(["beta", null, "alpha", "delta", "gamma"]);
    expect(usage.models.map(({ name }) => name)).toEqual([
      "example-model-b",
      null,
      "example-model-a",
      "example-model-d",
      "example-model-c",
    ]);
  });

  test("falls back to token order when no row has a price", () => {
    const usage = periodUsage(
      makeReport([
        makeRow({ agent: "alpha", model: "example-model-a", input: 200, cost: null }),
        makeRow({ agent: "beta", model: "example-model-b", input: 500, cost: null }),
        makeRow({ agent: null, model: null, input: 350, cost: null }),
      ]),
      7,
    );
    expect(usage.agents.map(({ name }) => name)).toEqual(["beta", null, "alpha"]);
    expect(usage.models.map(({ name }) => name)).toEqual([
      "example-model-b",
      null,
      "example-model-a",
    ]);
  });

  test("breaks cost ties by tokens and then by name", () => {
    const usage = periodUsage(
      makeReport([
        makeRow({ agent: "gamma", model: "example-model-c", input: 300, cost: 15 }),
        makeRow({ agent: "alpha", model: "example-model-a", input: 300, cost: 15 }),
        makeRow({ agent: "beta", model: "example-model-b", input: 600, cost: 15 }),
      ]),
      7,
    );
    expect(usage.agents.map(({ name }) => name)).toEqual(["beta", "alpha", "gamma"]);
    expect(usage.models.map(({ name }) => name)).toEqual([
      "example-model-b",
      "example-model-a",
      "example-model-c",
    ]);
  });
});
