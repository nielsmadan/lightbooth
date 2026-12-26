import type { TokenParts, UsageCoverage, UsageReport, UsageRow } from "../shared/api";

const DAY_MS = 86_400_000;

export const PERIODS = [1, 7, 30] as const;
export type Period = (typeof PERIODS)[number];

export const TOKEN_PARTS = ["cacheRead", "cacheWrite", "input", "output"] as const;

const shiftDay = (day: string, by: number): string =>
  new Date(Date.parse(day) + by * DAY_MS).toISOString().slice(0, 10);

export const hasFigures = ({ status, days }: UsageReport): boolean =>
  (status === "ok" || status === "stale") && days.length > 0;

export const latestDay = ({ days }: UsageReport): string | null => days.toSorted().at(-1) ?? null;

export function offeredPeriods(report: UsageReport): Period[] {
  const last = latestDay(report);
  if (last === null) return [];
  return PERIODS.filter((_, index) => {
    const shorter = PERIODS[index - 1];
    return shorter === undefined || report.days.some((day) => day <= shiftDay(last, -shorter));
  });
}

export function shownPeriod(offered: readonly Period[], wanted: Period): Period {
  return offered.filter((period) => period <= wanted).at(-1) ?? 1;
}

export const totalOf = (parts: TokenParts): number =>
  TOKEN_PARTS.reduce((sum, part) => sum + parts[part], 0);

export function sumParts(rows: readonly TokenParts[]): TokenParts {
  const sum = (part: keyof TokenParts) => rows.reduce((total, row) => total + row[part], 0);
  return {
    input: sum("input"),
    output: sum("output"),
    cacheRead: sum("cacheRead"),
    cacheWrite: sum("cacheWrite"),
  };
}

export interface DayUsage {
  day: string;
  state: "counted" | "no-report" | "no-figures";
  parts: TokenParts;
}

export interface NamedUsage {
  name: string | null;
  tokens: number;
}

export interface AgentUsage extends NamedUsage {
  projects: NamedUsage[];
}

export interface ModelUsage extends NamedUsage {
  harnesses: string[];
}

export interface HarnessCoverage {
  harness: string;
  reason: string | null;
  complete: boolean;
  days: number;
  incompleteDays: number;
  excluded: number | null;
}

export interface PeriodUsage {
  days: DayUsage[];
  countedDays: number;
  parts: TokenParts;
  tokens: number;
  agents: AgentUsage[];
  models: ModelUsage[];
  coverage: HarnessCoverage[];
}

function groupBy<T>(items: readonly T[], key: (item: T) => string | null): [string | null, T[]][] {
  const groups = new Map<string | null, T[]>();
  for (const item of items) {
    const name = key(item);
    groups.set(name, [...(groups.get(name) ?? []), item]);
  }
  return [...groups];
}

const biggestFirst = (a: NamedUsage, b: NamedUsage): number =>
  b.tokens - a.tokens || (a.name ?? "").localeCompare(b.name ?? "");

const tokensOf = (rows: readonly UsageRow[]): number => totalOf(sumParts(rows));

function dayUsage(report: UsageReport, day: string): DayUsage {
  const rows = report.rows.filter((row) => row.day === day);
  const parts = sumParts(rows);
  if (!report.days.includes(day)) return { day, state: "no-report", parts };
  const gap = report.coverage.some((entry) => entry.day === day && !entry.complete);
  return { day, state: rows.length === 0 && gap ? "no-figures" : "counted", parts };
}

// The order of `coverage[].reason` in Slime Mold's usage report contract, most serious first.
const REASON_ORDER = [
  "source_unavailable",
  "invalid_root",
  "unsafe_path",
  "unsupported_harness",
  "unsupported_format",
  "excluded",
  "mixed_or_unknown",
  "conflicting_admission",
  "source_changed",
  "malformed_record",
  "incomplete_record",
  "missing_session_id",
  "invalid_timestamp",
  "invalid_usage",
  "unallocated_facts",
  "cumulative_only",
  "incomplete",
  "missing_usage",
];

function harnessCoverage(harness: string, entries: readonly UsageCoverage[]): HarnessCoverage {
  const incomplete = entries.filter((entry) => !entry.complete);
  const counts = entries.map((entry) => entry.excludedSessions);
  const [reason = null] = incomplete
    .map((entry) => entry.reason)
    .toSorted((a, b) => REASON_ORDER.indexOf(a ?? "") - REASON_ORDER.indexOf(b ?? ""));
  return {
    harness,
    reason,
    complete: incomplete.length === 0,
    days: entries.length,
    incompleteDays: incomplete.length,
    excluded: counts.some((count) => count === null)
      ? null
      : Math.max(...counts.map((count) => count ?? 0)),
  };
}

export function periodUsage(report: UsageReport, period: Period): PeriodUsage {
  const last = latestDay(report);
  const first = report.days.toSorted()[0];
  if (last === null || first === undefined) {
    const parts = sumParts([]);
    return { days: [], countedDays: 0, parts, tokens: 0, agents: [], models: [], coverage: [] };
  }
  const days = Array.from({ length: period }, (_, i) => shiftDay(last, i - period + 1)).filter(
    (day) => day >= first,
  );
  const inPeriod = ({ day }: { day: string }) => days.includes(day);
  const rows = report.rows.filter(inPeriod);
  const parts = sumParts(rows);
  const shown = days.map((day) => dayUsage(report, day));
  return {
    days: shown,
    countedDays: shown.filter(({ state }) => state === "counted").length,
    parts,
    tokens: totalOf(parts),
    agents: groupBy(rows, (row) => row.agent)
      .map(([name, own]) => ({
        name,
        tokens: tokensOf(own),
        projects: groupBy(
          own.filter((row) => row.project !== null),
          (row) => row.project,
        )
          .map(([project, part]) => ({ name: project, tokens: tokensOf(part) }))
          .toSorted(biggestFirst),
      }))
      .toSorted(biggestFirst),
    models: groupBy(rows, (row) => row.model)
      .map(([name, own]) => ({
        name,
        tokens: tokensOf(own),
        harnesses: [...new Set(own.map((row) => row.harness))].toSorted(),
      }))
      .toSorted(biggestFirst),
    coverage: groupBy(report.coverage.filter(inPeriod), (entry) => entry.harness)
      .map(([harness, entries]) => harnessCoverage(harness ?? "", entries))
      .toSorted((a, b) => a.harness.localeCompare(b.harness)),
  };
}
