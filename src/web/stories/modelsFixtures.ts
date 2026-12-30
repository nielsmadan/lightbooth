import type { ModelProfile, ModelsResponse, ModelsSnapshot } from "../../shared/api";

export type ModelsState =
  | "populated"
  | "old"
  | "no-key"
  | "unread"
  | "unknown-status"
  | "no-profiles"
  | "source-error"
  | "off";

const profile = (
  level: string | null,
  provider: string | null,
  model: string,
  over: Partial<ModelProfile> = {},
): ModelProfile => ({
  profile: `${provider ?? "example-spare"}-${level ?? "none"}-${model}`,
  level,
  provider,
  model,
  effort: "medium",
  score: null,
  costPerTaskUsd: null,
  beatenBy: null,
  ...over,
});

const PROFILES: ModelProfile[] = [
  profile("tiny", "gamma", "example-local-1", { effort: null, score: 12, costPerTaskUsd: 0 }),
  profile("low", "alpha", "example-small-1", {
    effort: "low",
    score: 21.5,
    costPerTaskUsd: 0.04,
  }),
  profile("low", "beta", "example-swift-1", {
    score: 20,
    costPerTaskUsd: 0.11,
    beatenBy: {
      model: "example-swift-2",
      effort: "low",
      score: 26.5,
      costPerTaskUsd: 0.07,
    },
  }),
  profile("mid", "alpha", "example-middle-1", { score: 33, costPerTaskUsd: 0.31 }),
  profile("mid", "alpha", "example-middle-2", { effort: "low", score: 31, costPerTaskUsd: 0.22 }),
  profile("mid", "beta", "example-swift-2", { score: 30.5, costPerTaskUsd: 0.18 }),
  profile("mid", "gamma", "example-new-1", { effort: "high" }),
  profile("high", "alpha", "example-large-1", { effort: "high", score: 47, costPerTaskUsd: 1.4 }),
  profile("high", "beta", "example-strong-1", { score: 44.5, costPerTaskUsd: 0.95 }),
  profile("top", "alpha", "example-large-1", { effort: "max", score: 51, costPerTaskUsd: 2.75 }),
  profile("top", "beta", "example-strong-1", { effort: "high", score: 49, costPerTaskUsd: 1.6 }),
  profile("review", "beta", "example-strong-1", { effort: "low", score: 38, costPerTaskUsd: 0.6 }),
  profile(null, null, "example-spare-1", { score: 9, costPerTaskUsd: 0.5 }),
];

const withoutValues = PROFILES.map((p) => ({
  ...p,
  score: null,
  costPerTaskUsd: null,
  beatenBy: null,
}));

export function modelsFor(state: ModelsState, time: string, epoch: number): ModelsResponse {
  if (state === "off") return { serverTime: time, off: true };
  if (state === "source-error") {
    return {
      serverTime: time,
      models: {
        ok: false,
        error: {
          source: "slimemold",
          command: "slimemold models --json",
          message: "unsupported schema_version 2",
        },
        fetchedAt: time,
        warnings: [],
      },
    };
  }
  const answer = (over: Partial<ModelsSnapshot>): ModelsResponse => ({
    serverTime: time,
    models: {
      ok: true,
      data: {
        status: "ok",
        problem: null,
        source: { name: "Example Index", url: "https://example.com/" },
        fetchedAt: epoch - 5 * 3600,
        indexVersion: "1.0",
        profiles: PROFILES,
        ...over,
      },
      fetchedAt: time,
      warnings: [],
      stale: null,
    },
  });
  const nothingFetched = { fetchedAt: null, indexVersion: null, profiles: withoutValues };
  switch (state) {
    case "populated":
      return answer({});
    case "old":
      return answer({
        fetchedAt: epoch - 9 * 86_400,
        problem: "The last fetch failed: Example Index did not answer.",
      });
    case "no-key":
      return answer({ status: "off", ...nothingFetched });
    case "unread":
      return answer({ status: "unread", ...nothingFetched });
    case "unknown-status":
      return answer({ status: "example-status" });
    case "no-profiles":
      return answer({ profiles: [] });
  }
}
