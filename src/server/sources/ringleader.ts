import { z } from "zod";
import type { QuotaWindow } from "../../shared/api";
import type { UsageHome, UsageSourceName } from "../config";
import type { Runner } from "../run";
import {
  type Parsed,
  parseEnvelope,
  parseRecords,
  runJsonCommand,
  type SourceContext,
} from "./common";

export const DAY_MS = 86_400_000;

export function dayKey(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

export const USAGE_ENV_STRIP = [
  "CLAUDE_CONFIG_DIR",
  "CODEX_HOME",
  "PI_CODING_AGENT_DIR",
  "SESSION_TRACKER_PROJECTS_DIR",
  "CODEX_SESSIONS_DIR",
  "PI_SESSIONS_DIR",
] as const;

const USAGE_HOME_ENV: Record<UsageSourceName, (typeof USAGE_ENV_STRIP)[number]> = {
  claude: "CLAUDE_CONFIG_DIR",
  codex: "CODEX_HOME",
  pi: "PI_CODING_AGENT_DIR",
};

const rowSchema = z
  .object({
    key: z.string(),
    tokens: z.number(),
    cost: z.number().optional(),
    cost_partial: z.boolean().optional(),
  })
  .transform((r) => ({
    key: r.key,
    tokens: r.tokens,
    cost: r.cost ?? null,
    costPartial: r.cost_partial ?? false,
  }));

const usageEnvelope = z.object({
  version: z.literal(1),
  kind: z.literal("usage_local"),
  since: z.string().nullable(),
  total_tokens: z.number(),
  total_cost: z.number().nullable(),
  cost_partial: z.boolean().optional(),
  per_day: z.record(z.string(), z.number()),
  rows: z.array(z.unknown()),
});

const windowSchema = z
  .object({
    provider: z.string(),
    window: z.string(),
    used_percent: z.number(),
    window_minutes: z.number(),
    resets_at: z.string(),
    plan_type: z.string().nullable(),
    as_of: z.string(),
  })
  .transform(
    (w): QuotaWindow => ({
      provider: w.provider,
      window: w.window,
      usedPercent: w.used_percent,
      windowMinutes: w.window_minutes,
      resetsAt: w.resets_at,
      asOf: w.as_of,
      planType: w.plan_type,
    }),
  );

const windowsEnvelope = z.record(z.string(), z.unknown());

type UsageRow = z.output<typeof rowSchema>;

interface UsageRun {
  since: string | null;
  totalTokens: number;
  totalCost: number | null;
  costPartial: boolean;
  perDay: Record<string, number>;
  rows: UsageRow[];
}

export interface UsageRunResult {
  home: UsageHome | null;
  usage: UsageRun;
  warnings: string[];
}

export function parseUsage(json: unknown): { usage: UsageRun; warnings: string[] } {
  const env = parseEnvelope("ringleader", usageEnvelope, json, "version");
  const rows = parseRecords("ringleader", rowSchema, env.rows);
  return {
    usage: {
      since: env.since,
      totalTokens: env.total_tokens,
      totalCost: env.total_cost,
      costPartial: env.cost_partial ?? false,
      perDay: env.per_day,
      rows: rows.records,
    },
    warnings: rows.warnings,
  };
}

export function parseWindows(json: unknown): Parsed<QuotaWindow> {
  const env = parseEnvelope("ringleader", windowsEnvelope, json, null);
  const providers = Object.entries(env).filter(([provider]) => !provider.endsWith("_expired"));
  const valid = providers.flatMap(([provider, windows]) =>
    isPlainObject(windows) ? [[provider, windows] as const] : [],
  );
  const entries = valid.flatMap(([provider, windows]) =>
    Object.entries(windows).map(([window, value]) =>
      isPlainObject(value) ? { ...value, provider, window } : { provider, window },
    ),
  );
  const parsed = parseRecords("ringleader", windowSchema, entries);
  const skipped = providers.length - valid.length;
  return skipped > 0
    ? {
        records: parsed.records,
        warnings: [`${skipped} ringleader providers skipped`, ...parsed.warnings],
      }
    : parsed;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function usageSince(now: number, days: number): string {
  const today = Math.floor(now / DAY_MS) * DAY_MS;
  return dayKey(today - (days - 1) * DAY_MS);
}

function usageEnv(home: UsageHome | null): Record<string, string | undefined> {
  const stripped = Object.fromEntries(USAGE_ENV_STRIP.map((key) => [key, undefined]));
  return home ? { ...stripped, [USAGE_HOME_ENV[home.source]]: home.dir } : stripped;
}

function usageArgs(since: string, home: UsageHome | null): string[] {
  const sourceArgs = home ? ["--source", home.source] : [];
  return ["usage", "--since", since, ...sourceArgs, "--by", "source", "--json"];
}

export function fetchUsage(
  runner: Runner,
  ctx: SourceContext,
  options: { homes: UsageHome[]; days: number; now: number },
): Promise<UsageRunResult[]> {
  const since = usageSince(options.now, options.days);
  const homes: (UsageHome | null)[] = [null, ...options.homes];
  return Promise.all(
    homes.map(async (home) => {
      const parsed = await runJsonCommand(runner, {
        source: "ringleader",
        ctx,
        args: usageArgs(since, home),
        env: usageEnv(home),
        parse: parseUsage,
      });
      return { home, ...parsed };
    }),
  );
}

export function fetchWindows(runner: Runner, ctx: SourceContext): Promise<Parsed<QuotaWindow>> {
  return runJsonCommand(runner, {
    source: "ringleader",
    ctx,
    args: ["usage", "windows", "--json"],
    env: usageEnv(null),
    parse: parseWindows,
  });
}
