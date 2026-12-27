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

export interface CostSummary {
  amount: number | null;
  partial: boolean;
  unpricedTokens: number;
  partialRows: boolean;
}

export interface NamedUsage {
  name: string | null;
  tokens: number;
}

export interface AgentUsage extends NamedUsage {
  cost: CostSummary;
  projects: NamedUsage[];
}

export interface ModelUsage extends NamedUsage {
  cost: CostSummary;
  harnesses: string[];
}

export interface GroupUsage {
  group: string | null;
  tokens: number;
  cost: CostSummary;
}

export interface DayImplementation {
  day: string;
  state: DayUsage["state"];
  basis: "cost" | "tokens" | null;
  share: number | null;
  partial: boolean;
}

export interface ImplementationSummary {
  tokens: number;
  tokenShare: number | null;
  cost: CostSummary;
  costShare: number | null;
  byDay: DayImplementation[];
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
  cost: CostSummary;
  hasGroups: boolean;
  groups: GroupUsage[];
  implementation: ImplementationSummary;
  agents: AgentUsage[];
  models: ModelUsage[];
  coverage: HarnessCoverage[];
}

export const SPORE_GROUP = "spore";

export function groupLabel(group: string | null): string {
  if (group === null) return "Not attributed";
  if (group === SPORE_GROUP) return "Spores (implementation)";
  return group.charAt(0).toUpperCase() + group.slice(1);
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

function costFirst(
  a: NamedUsage & { cost: CostSummary },
  b: NamedUsage & { cost: CostSummary },
  byCost: boolean,
): number {
  if (byCost) {
    const diff = (b.cost.amount ?? -1) - (a.cost.amount ?? -1);
    if (diff !== 0) return diff;
  }
  return biggestFirst(a, b);
}

const tokensOf = (rows: readonly UsageRow[]): number => totalOf(sumParts(rows));

const EMPTY_COST: CostSummary = {
  amount: null,
  partial: false,
  unpricedTokens: 0,
  partialRows: false,
};

export function summarizeCost(rows: readonly UsageRow[]): CostSummary {
  const priced = rows.filter((row) => (row.cost ?? null) !== null);
  const unpriced = rows.filter((row) => (row.cost ?? null) === null);
  const unpricedTokens = tokensOf(unpriced);
  const partialRows = rows.some((row) => row.costPartial === true);
  if (priced.length === 0) {
    return { amount: null, partial: rows.length > 0, unpricedTokens, partialRows };
  }
  const amount = priced.reduce((sum, row) => sum + (row.cost ?? 0), 0);
  return { amount, partial: unpriced.length > 0 || partialRows, unpricedTokens, partialRows };
}

function groupOrder(a: GroupUsage, b: GroupUsage, byCost: boolean): number {
  if (a.group === SPORE_GROUP && b.group !== SPORE_GROUP) return -1;
  if (b.group === SPORE_GROUP && a.group !== SPORE_GROUP) return 1;
  if (a.group === null && b.group !== null) return 1;
  if (b.group === null && a.group !== null) return -1;
  if (byCost) {
    const diff = (b.cost.amount ?? -1) - (a.cost.amount ?? -1);
    if (diff !== 0) return diff;
  }
  return b.tokens - a.tokens || (a.group ?? "").localeCompare(b.group ?? "");
}

function dayImplementation(
  day: DayUsage,
  dayRows: readonly UsageRow[],
  hasGroups: boolean,
): DayImplementation {
  if (day.state !== "counted" || !hasGroups) {
    return { day: day.day, state: day.state, basis: null, share: null, partial: false };
  }
  const totalTokens = tokensOf(dayRows);
  if (totalTokens === 0) {
    return { day: day.day, state: day.state, basis: null, share: null, partial: false };
  }
  const sporeRows = dayRows.filter((row) => row.group === SPORE_GROUP);
  const totalCost = summarizeCost(dayRows);
  const sporeCost = summarizeCost(sporeRows);
  if (
    totalCost.amount !== null &&
    totalCost.amount > 0 &&
    (sporeRows.length === 0 || sporeCost.amount !== null)
  ) {
    return {
      day: day.day,
      state: day.state,
      basis: "cost",
      share: (sporeCost.amount ?? 0) / totalCost.amount,
      partial: totalCost.partial,
    };
  }
  return {
    day: day.day,
    state: day.state,
    basis: "tokens",
    share: tokensOf(sporeRows) / totalTokens,
    partial: false,
  };
}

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
    return {
      days: [],
      countedDays: 0,
      parts,
      tokens: 0,
      cost: EMPTY_COST,
      hasGroups: false,
      groups: [],
      implementation: {
        tokens: 0,
        tokenShare: null,
        cost: EMPTY_COST,
        costShare: null,
        byDay: [],
      },
      agents: [],
      models: [],
      coverage: [],
    };
  }
  const days = Array.from({ length: period }, (_, i) => shiftDay(last, i - period + 1)).filter(
    (day) => day >= first,
  );
  const inPeriod = ({ day }: { day: string }) => days.includes(day);
  const rows = report.rows.filter(inPeriod);
  const parts = sumParts(rows);
  const tokens = totalOf(parts);
  const cost = summarizeCost(rows);
  const shown = days.map((day) => dayUsage(report, day));
  const hasGroups = rows.some((row) => row.group !== undefined);
  const byCost = cost.amount !== null;
  const groups = hasGroups
    ? groupBy(rows, (row) => row.group ?? null)
        .map(([group, own]) => ({
          group,
          tokens: tokensOf(own),
          cost: summarizeCost(own),
        }))
        .toSorted((a, b) => groupOrder(a, b, byCost))
    : [];
  const sporeRows = hasGroups ? rows.filter((row) => row.group === SPORE_GROUP) : [];
  const sporeTokens = tokensOf(sporeRows);
  const sporeCost = summarizeCost(sporeRows);
  const costShare =
    hasGroups && cost.amount !== null && cost.amount > 0
      ? sporeRows.length === 0
        ? 0
        : sporeCost.amount === null
          ? null
          : sporeCost.amount / cost.amount
      : null;
  const tokenShare = hasGroups && tokens > 0 ? sporeTokens / tokens : null;
  const byDay = shown.map((day) =>
    dayImplementation(
      day,
      rows.filter((row) => row.day === day.day),
      hasGroups,
    ),
  );
  return {
    days: shown,
    countedDays: shown.filter(({ state }) => state === "counted").length,
    parts,
    tokens,
    cost,
    hasGroups,
    groups,
    implementation: {
      tokens: sporeTokens,
      tokenShare,
      cost: sporeCost,
      costShare,
      byDay,
    },
    agents: groupBy(rows, (row) => row.agent)
      .map(([name, own]) => ({
        name,
        tokens: tokensOf(own),
        cost: summarizeCost(own),
        projects: groupBy(
          own.filter((row) => row.project !== null),
          (row) => row.project,
        )
          .map(([project, part]) => ({ name: project, tokens: tokensOf(part) }))
          .toSorted(biggestFirst),
      }))
      .toSorted((a, b) => costFirst(a, b, byCost)),
    models: groupBy(rows, (row) => row.model)
      .map(([name, own]) => ({
        name,
        tokens: tokensOf(own),
        cost: summarizeCost(own),
        harnesses: [...new Set(own.map((row) => row.harness))].toSorted(),
      }))
      .toSorted((a, b) => costFirst(a, b, byCost)),
    coverage: groupBy(report.coverage.filter(inPeriod), (entry) => entry.harness)
      .map(([harness, entries]) => harnessCoverage(harness ?? "", entries))
      .toSorted((a, b) => a.harness.localeCompare(b.harness)),
  };
}
