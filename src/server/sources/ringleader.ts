import { z } from "zod";
import { type AccountLimits, HARNESSES } from "../../shared/api";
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

const limitsEnvelope = z.object({
  version: z.literal(1),
  kind: z.literal("usage_limits"),
  diagnostic: z.object({ code: z.string() }).nullable(),
  results: z.array(z.unknown()),
});

const timestamp = z.string().refine((value) => !Number.isNaN(Date.parse(value)));

const limitResult = camelKeys(
  z.object({
    account: z.object({ label: z.string() }),
    provider: z.string(),
    status: z.string(),
    stale: z.boolean(),
    fetched_at: timestamp.nullable(),
    data: z.object({ windows: z.array(z.unknown()) }).nullable(),
  }),
);

const limitWindow = camelKeys(
  z.object({
    key: z.string(),
    label: z.string(),
    used_percent: z.number().nullable(),
    duration_minutes: z.number().nullable(),
    resets_at: timestamp.nullable(),
  }),
);

export type UsageRow = z.output<typeof rowSchema>;
export type UsageRun = z.output<typeof usageTotals> & { rows: UsageRow[] };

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

export function parseLimits(json: unknown): Parsed<AccountLimits> {
  const env = parseEnvelope("ringleader", limitsEnvelope, json, "version");
  if (env.diagnostic !== null) {
    throw new Error(`ringleader could not read the accounts (${env.diagnostic.code})`);
  }
  const results = parseRecords("ringleader", limitResult, env.results);
  const accounts = results.records.map(({ account, data, ...result }) => {
    const windows = parseRecords("ringleader", limitWindow, data?.windows ?? []);
    return {
      record: { ...result, label: account.label, windows: windows.records },
      warnings: windows.warnings,
    };
  });
  return {
    records: accounts.map(({ record }) => record),
    warnings: [...results.warnings, ...accounts.flatMap(({ warnings }) => warnings)],
  };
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

export const limits: Invocation<Parsed<AccountLimits>> = {
  source: "ringleader",
  args: ["usage", "limits", "--json"],
  env: usageEnv(null),
  parse: parseLimits,
};
