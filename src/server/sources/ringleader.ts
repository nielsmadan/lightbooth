import { z } from "zod";
import type { AccountLimits } from "../../shared/api";
import { camelKeys } from "../schema";
import { type Invocation, type Parsed, parseEnvelope, parseRecords } from "./common";

const LIMITS_ENV_STRIP = [
  "CLAUDE_CONFIG_DIR",
  "CODEX_HOME",
  "PI_CODING_AGENT_DIR",
  "SESSION_TRACKER_PROJECTS_DIR",
  "CODEX_SESSIONS_DIR",
  "PI_SESSIONS_DIR",
];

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

export const limits: Invocation<Parsed<AccountLimits>> = {
  source: "ringleader",
  args: ["usage", "limits", "--json"],
  env: Object.fromEntries(LIMITS_ENV_STRIP.map((key) => [key, undefined])),
  parse: parseLimits,
};
