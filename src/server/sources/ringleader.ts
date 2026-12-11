import { z } from "zod";
import { HARNESSES } from "../../shared/api";
import { HARNESS_HOMES, type UsageHome } from "../harness";
import { camelKeys, orNull } from "../schema";
import { type Invocation, type Parsed, parseEnvelope, parseRecords } from "./common";

const SESSION_DIR_ENV = ["SESSION_TRACKER_PROJECTS_DIR", "CODEX_SESSIONS_DIR", "PI_SESSIONS_DIR"];

const USAGE_ENV_STRIP = [
  ...HARNESSES.map((harness) => HARNESS_HOMES[harness].env),
  ...SESSION_DIR_ENV,
];

const rowSchema = camelKeys(
  z.object({
    key: z.string(),
    tokens: z.number(),
    cost: orNull(z.number()),
    cost_partial: z.boolean().default(false),
  }),
);

const usageEnvelope = z.object({
  version: z.literal(1),
  kind: z.literal("usage_local"),
  rows: z.array(z.unknown()),
});

const usageTotals = camelKeys(
  z.object({
    since: z.string().nullable(),
    total_tokens: z.number(),
    total_cost: z.number().nullable(),
    cost_partial: z.boolean().default(false),
    per_day: z.record(z.string(), z.number()),
  }),
);

const windowSchema = camelKeys(
  z.object({
    harness: z.string(),
    window: z.string(),
    used_percent: z.number(),
    window_minutes: z.number(),
    resets_at: z.string(),
    plan_type: z.string().nullable(),
    as_of: z.string(),
  }),
);

const windowsEnvelope = z.record(z.string(), z.unknown());

export type UsageRow = z.output<typeof rowSchema>;
export type UsageRun = z.output<typeof usageTotals> & { rows: UsageRow[] };
export type RlWindow = z.output<typeof windowSchema>;

export interface UsageRunResult {
  home: UsageHome | null;
  usage: UsageRun;
  warnings: string[];
}

export function parseUsage(json: unknown): { usage: UsageRun; warnings: string[] } {
  const env = parseEnvelope("ringleader", usageEnvelope, json, "version");
  const totals = parseEnvelope("ringleader", usageTotals, json, null);
  const rows = parseRecords("ringleader", rowSchema, env.rows);
  return { usage: { ...totals, rows: rows.records }, warnings: rows.warnings };
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function parseWindows(json: unknown): Parsed<RlWindow> {
  const env = parseEnvelope("ringleader", windowsEnvelope, json, null);
  const harnesses = Object.entries(env).filter(([harness]) => !harness.endsWith("_expired"));
  const valid = harnesses.flatMap(([harness, windows]) =>
    isPlainObject(windows) ? [[harness, windows] as const] : [],
  );
  const entries = valid.flatMap(([harness, windows]) =>
    Object.entries(windows).map(([window, value]) =>
      isPlainObject(value) ? { ...value, harness, window } : { harness, window },
    ),
  );
  const parsed = parseRecords("ringleader", windowSchema, entries);
  const skipped = harnesses.length - valid.length;
  return skipped > 0
    ? {
        records: parsed.records,
        warnings: [`${skipped} ringleader harnesses skipped`, ...parsed.warnings],
      }
    : parsed;
}

function usageEnv(home: UsageHome | null): Record<string, string | undefined> {
  const stripped = Object.fromEntries(USAGE_ENV_STRIP.map((key) => [key, undefined]));
  return home ? { ...stripped, [HARNESS_HOMES[home.harness].env]: home.dir } : stripped;
}

export function usage(since: string, home: UsageHome | null): Invocation<UsageRunResult> {
  const harnessArgs = home ? ["--source", home.harness] : [];
  return {
    source: "ringleader",
    args: ["usage", "--since", since, ...harnessArgs, "--by", "source", "--json"],
    env: usageEnv(home),
    parse: (json) => ({ home, ...parseUsage(json) }),
  };
}

export function usageRuns(
  since: string,
  homes: readonly UsageHome[],
): Invocation<UsageRunResult>[] {
  return [null, ...homes].map((home) => usage(since, home));
}

export const windows: Invocation<Parsed<RlWindow>> = {
  source: "ringleader",
  args: ["usage", "windows", "--json"],
  env: usageEnv(null),
  parse: parseWindows,
};
