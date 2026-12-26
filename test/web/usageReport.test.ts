import { describe, expect, test } from "vitest";
import { parseUsageReport } from "../../src/server/sources/slimemold";
import type { UsageReport } from "../../src/shared/api";
import { usageReportFor } from "../../src/web/stories/usageFixtures";
import {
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
      { name: "alpha", tokens: 4096, projects: [{ name: "example-project", tokens: 26 }] },
      { name: null, tokens: 10, projects: [] },
    ]);
  });

  test("groups models biggest first, with their harnesses", () => {
    expect(periodUsage(report, 7).models).toEqual([
      { name: "example-model-a", tokens: 4070, harnesses: ["claude"] },
      { name: "example-model-b", tokens: 26, harnesses: ["codex"] },
      { name: null, tokens: 10, harnesses: ["claude"] },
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
