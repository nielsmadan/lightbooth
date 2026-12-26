const row = (
  day: string,
  agent: string | null,
  model: string | null,
  tokens: readonly [number, number, number, number],
  rest: { project?: string; harness?: string } = {},
) => ({
  day,
  agent,
  project: rest.project ?? null,
  harness: rest.harness ?? "claude",
  model,
  input: tokens[0],
  output: tokens[1],
  cache_read: tokens[2],
  cache_write: tokens[3],
  cost: null,
  cost_partial: false,
});

export const usageReportDocument = {
  schema_version: 1,
  status: "ok",
  generated_at: 1796857200,
  zone: "Europe/Berlin",
  days: ["2026-12-08", "2026-12-09"],
  warnings: ["coverage_partial"],
  rows: [
    row("2026-12-08", "alpha", "example-model-a", [10, 20, 300, 40]),
    row("2026-12-09", "alpha", "example-model-a", [100, 200, 3000, 400]),
    row("2026-12-09", "alpha", "example-model-b", [5, 6, 7, 8], {
      project: "example-project",
      harness: "codex",
    }),
    row("2026-12-09", null, null, [1, 2, 3, 4]),
  ],
  coverage: [
    {
      day: "2026-12-08",
      harness: "claude",
      complete: true,
      reason: null,
      excluded_sessions: 0,
    },
    {
      day: "2026-12-09",
      harness: "claude",
      complete: true,
      reason: null,
      excluded_sessions: 2,
    },
    {
      day: "2026-12-09",
      harness: "codex",
      complete: false,
      reason: "unsupported_format",
      excluded_sessions: null,
    },
  ],
};

export const emptyUsageReport = (status: string) => ({
  ...usageReportDocument,
  status,
  generated_at: null,
  zone: status === "unconfigured" ? null : usageReportDocument.zone,
  days: [],
  warnings: [`snapshot_${status}`],
  rows: [],
  coverage: [],
});
