import type { UsageReport, UsageRow } from "../../shared/api";

export type UsageState =
  | "ok"
  | "partial"
  | "partial-cost"
  | "no-groups"
  | "no-cost"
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

// Busy and quiet days, so the bars and daily implementation shares differ.
const WAVE = [1, 0.62, 1.3, 0.2, 0.05, 0.9, 1.1];
const SPORE_WAVE = [0.85, 1.25, 0.6, 1.4, 0.9, 1.15, 0.95];

const sources: Omit<UsageRow, "day">[] = [
  [
    "alpha",
    null,
    "example-group",
    "claude",
    "example-model-a",
    2_100_000,
    9_800_000,
    1_450_000_000,
    61_000_000,
    18.4,
  ],
  [
    "alpha",
    "example-project",
    "spore",
    "codex",
    "example-model-b",
    41_000_000,
    3_900_000,
    820_000_000,
    0,
    24.6,
  ],
  [
    "alpha",
    "example-site",
    "spore",
    "antigravity",
    "example-model-c",
    12_000_000,
    800_000,
    95_000_000,
    0,
    9.2,
  ],
  [
    "beta",
    null,
    "example-group",
    "claude",
    "example-model-a",
    900_000,
    4_100_000,
    610_000_000,
    24_000_000,
    7.8,
  ],
  [
    null,
    null,
    null,
    "claude",
    "example-model-a",
    1_300_000,
    6_000_000,
    940_000_000,
    47_000_000,
    11.5,
  ],
  [
    "gamma",
    null,
    "example-monitors",
    "pi",
    "example-model-b",
    6_000_000,
    700_000,
    88_000_000,
    0,
    3.1,
  ],
  ["example-lead", null, "example-group", "pi", null, 40_000, 9_000, 310_000, 0, 0.25],
].map(([agent, project, group, harness, model, input, output, cacheRead, cacheWrite, cost]) => ({
  agent,
  project,
  group,
  harness,
  model,
  input,
  output,
  cacheRead,
  cacheWrite,
  cost,
  costPartial: false,
})) as Omit<UsageRow, "day">[];

interface ReportMode {
  partialCoverage?: boolean;
  costMode?: "full" | "partial" | "none";
  omitGroups?: boolean;
}

const rowsOf = (day: string, index: number, mode: ReportMode): UsageRow[] => {
  const scale = WAVE[index % WAVE.length] ?? 1;
  const sporeScale = SPORE_WAVE[index % SPORE_WAVE.length] ?? 1;
  return sources.map((row) => {
    const factor = row.group === "spore" ? scale * sporeScale : scale;
    const baseCost =
      row.cost === null || row.cost === undefined ? null : +(row.cost * factor).toFixed(2);
    const cost =
      mode.costMode === "none"
        ? null
        : mode.costMode === "partial" && (row.model === null || row.group === "example-monitors")
          ? null
          : baseCost;
    const costPartial =
      mode.costMode === "partial" && row.group === "spore" && row.harness === "antigravity";
    const built: UsageRow = {
      ...row,
      day,
      input: Math.round(row.input * factor),
      output: Math.round(row.output * factor),
      cacheRead: Math.round(row.cacheRead * factor),
      cacheWrite: Math.round(row.cacheWrite * factor),
      cost,
      costPartial,
    };
    if (mode.omitGroups) {
      const { group: _, ...withoutGroup } = built;
      return withoutGroup;
    }
    return built;
  });
};

const REASONS: Record<string, string> = {
  antigravity: "missing_usage",
  codex: "unsupported_format",
};
const EXCLUDED: Record<string, number | null> = { antigravity: 0, claude: 2, codex: 15, pi: null };

function report(days: string[], mode: ReportMode = {}): UsageReport {
  const partial = mode.partialCoverage ?? false;
  return {
    status: "ok",
    generatedAt: LAST / 1000 + DAY_MS / 1000 + 4 * 3600,
    zone: "Europe/Berlin",
    days,
    notes: partial ? ["coverage_partial"] : [],
    rows: days.flatMap((day, index) => rowsOf(day, index, mode)),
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
      return report(lastDays(7));
    case "partial":
      return report(lastDays(7), { partialCoverage: true });
    case "partial-cost":
      return report(lastDays(7), { costMode: "partial" });
    case "no-groups":
      return report(lastDays(7), { costMode: "none", omitGroups: true });
    case "no-cost":
      return report(lastDays(7), { costMode: "none" });
    case "one-day":
      return report(lastDays(1), { partialCoverage: true });
    case "no-figures":
      return { ...report(lastDays(1), { partialCoverage: true }), rows: [] };
    case "month":
      return report(lastDays(30), { partialCoverage: true });
    case "gap":
      return report(lastDays(7).filter((_, i) => i !== 3));
    case "stale":
      return {
        ...report(lastDays(8).slice(0, 6)),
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
