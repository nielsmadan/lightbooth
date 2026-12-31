import type { BetterModel, ModelProfile } from "../shared/api";
import { taskDollars } from "./amounts";

export const NO_VALUE = "no value";

export interface ModelRow {
  level: string;
  cells: { provider: string; profiles: ModelProfile[] }[];
}

export interface ModelTable {
  providers: string[];
  rows: ModelRow[];
}

const distinct = (values: readonly (string | null)[]): string[] => [
  ...new Set(values.filter((value) => value !== null)),
];

export function modelTable(profiles: readonly ModelProfile[]): ModelTable {
  const placed = profiles.filter((p) => p.level !== null && p.provider !== null);
  const levelCount = (provider: string) =>
    distinct(placed.filter((p) => p.provider === provider).map((p) => p.level)).length;
  const providers = distinct(placed.map((p) => p.provider)).sort(
    (a, b) => levelCount(b) - levelCount(a),
  );
  const rows = distinct(placed.map((p) => p.level)).map((level) => ({
    level,
    cells: providers.map((provider) => ({
      provider,
      profiles: placed.filter((p) => p.level === level && p.provider === provider),
    })),
  }));
  return { providers, rows };
}

const score = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 });

export const scoreText = (value: number | null): string =>
  value === null ? NO_VALUE : score.format(value);

export const costPerTaskText = (value: number | null): string =>
  value === null ? NO_VALUE : taskDollars(value);

function gap(
  better: number | null,
  own: number | null,
  format: (value: number) => string,
  [more, less]: readonly [string, string],
): string {
  if (better === null || own === null) return "";
  if (better === own) return " (the same)";
  return ` (${format(Math.abs(better - own))} ${better > own ? more : less})`;
}

export function beatenText(profile: ModelProfile, better: BetterModel): string {
  const name = better.effort === null ? better.model : `${better.model} at ${better.effort} effort`;
  const scoreGap = gap(better.score, profile.score, scoreText, ["higher", "lower"]);
  const costGap = gap(better.costPerTaskUsd, profile.costPerTaskUsd, taskDollars, ["more", "less"]);
  return `Beaten by ${name}: score ${scoreText(better.score)}${scoreGap}, cost ${costPerTaskText(better.costPerTaskUsd)}${costGap}`;
}

export function webUrl(url: string | null): string | null {
  return url !== null && /^https?:\/\//i.test(url) ? url : null;
}
