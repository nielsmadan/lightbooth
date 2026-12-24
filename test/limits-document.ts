const account = (label: string, provider: string) => ({
  id: `example-${provider}`,
  label,
  provider,
  origin: "detected",
});

export const limitsDocument = {
  version: 1,
  kind: "usage_limits",
  diagnostic: null,
  results: [
    {
      account: account("Claude Code", "claude"),
      provider: "claude",
      status: "ok",
      stale: false,
      fetched_at: "2026-12-10T22:25:00+00:00",
      data: {
        plan: null,
        windows: [
          {
            key: "five_hour",
            label: "5-hour",
            used_percent: 42.5,
            duration_minutes: 300,
            resets_at: "2026-12-11T01:00:00+00:00",
          },
        ],
      },
      diagnostic: null,
    },
    {
      account: account("Codex", "codex"),
      provider: "codex",
      status: "not_configured",
      stale: false,
      fetched_at: null,
      data: null,
      diagnostic: { code: "opt_in_required", message: "example", retry_at: null },
    },
  ],
};
