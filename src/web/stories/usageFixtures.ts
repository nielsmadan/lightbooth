import type { UsageReport, UsageRow } from "../../shared/api";

export type UsageState =
  | "ok"
  | "partial"
  | "stale"
  | "gap"
  | "one-day"
  | "no-figures"
  | "month"
  | "missing"
  | "paused"
  | "unconfigured"
  | "unreadable"
  | "source-error"
  | "off";

const DAY_MS = 86_400_000;
const LAST = Date.parse("2025-12-31");
const dayBefore = (back: number) => new Date(LAST - back * DAY_MS).toISOString().slice(0, 10);

// Busy and quiet days, so the bars differ.
const WAVE = [1, 0.62, 1.3, 0.2, 0.05, 0.9, 1.1];

const sources: Omit<UsageRow, "day">[] = [
  ["alpha", null, "claude", "example-model-a", 2_100_000, 9_800_000, 1_450_000_000, 61_000_000],
  ["alpha", "example-project", "codex", "example-model-b", 41_000_000, 3_900_000, 820_000_000, 0],
  ["alpha", "example-site", "antigravity", "example-model-c", 12_000_000, 800_000, 95_000_000, 0],
  ["beta", null, "claude", "example-model-a", 900_000, 4_100_000, 610_000_000, 24_000_000],
  [null, null, "claude", "example-model-a", 1_300_000, 6_000_000, 940_000_000, 47_000_000],
  ["gamma", null, "pi", "example-model-b", 6_000_000, 700_000, 88_000_000, 0],
  ["example-lead", null, "pi", null, 40_000, 9_000, 310_000, 0],
].map(([agent, project, harness, model, input, output, cacheRead, cacheWrite]) => ({
  agent,
  project,
  harness,
  model,
  input,
  output,
  cacheRead,
  cacheWrite,
})) as Omit<UsageRow, "day">[];

const rowsOf = (day: string, index: number): UsageRow[] => {
  const scale = WAVE[index % WAVE.length] ?? 1;
  return sources.map((row) => ({
    ...row,
    day,
    input: Math.round(row.input * scale),
    output: Math.round(row.output * scale),
    cacheRead: Math.round(row.cacheRead * scale),
    cacheWrite: Math.round(row.cacheWrite * scale),
  }));
};

const REASONS: Record<string, string> = {
  antigravity: "missing_usage",
  codex: "unsupported_format",
};
const EXCLUDED: Record<string, number | null> = { antigravity: 0, claude: 2, codex: 15, pi: null };

function report(days: string[], partial: boolean): UsageReport {
  return {
    status: "ok",
    generatedAt: LAST / 1000 + DAY_MS / 1000 + 4 * 3600,
    zone: "Europe/Berlin",
    days,
    notes: partial ? ["coverage_partial"] : [],
    rows: days.flatMap(rowsOf),
    coverage: days.flatMap((day) =>
      ["antigravity", "claude", "codex", "pi"].map((harness) => {
        const reason = partial ? (REASONS[harness] ?? null) : null;
        return {
          day,
          harness,
          complete: reason === null,
          reason,
          excludedSessions: partial ? (EXCLUDED[harness] ?? null) : 0,
        };
      }),
    ),
  };
}

const lastDays = (count: number) =>
  Array.from({ length: count }, (_, i) => dayBefore(count - 1 - i));

export function usageReportFor(state: Exclude<UsageState, "source-error" | "off">): UsageReport {
  switch (state) {
    case "ok":
      return report(lastDays(7), false);
    case "partial":
      return report(lastDays(7), true);
    case "one-day":
      return report(lastDays(1), true);
    case "no-figures":
      return { ...report(lastDays(1), true), rows: [] };
    case "month":
      return report(lastDays(30), true);
    case "gap":
      return report(
        lastDays(7).filter((_, i) => i !== 3),
        false,
      );
    case "stale":
      return {
        ...report(lastDays(8).slice(0, 6), false),
        status: "stale",
        notes: ["snapshot_stale"],
      };
    default:
      return {
        status: state,
        generatedAt: null,
        zone: state === "unconfigured" ? null : "Europe/Berlin",
        days: [],
        notes: [`snapshot_${state}`],
        rows: [],
        coverage: [],
      };
  }
}
