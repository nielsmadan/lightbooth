import { join } from "node:path";
import { parse as parseToml } from "smol-toml";
import { z } from "zod";

export type UsageSourceName = "claude" | "codex" | "pi";

export interface UsageHome {
  source: UsageSourceName;
  dir: string;
}

export interface Config {
  host: string;
  port: number;
  allowedLogins: string[];
  allowedHosts: string[];
  group: string;
  clockHandle: string | null;
  usageDays: number;
  usageHomes: UsageHome[];
  commands: { bellhop: string; hooklinesinker: string; callboard: string; rl: string };
}

export class ConfigError extends Error {
  override name = "ConfigError";
}

export const LOOPBACK_HOSTS = ["127.0.0.1", "::1", "localhost"];

const nonEmpty = z.string().min(1);

const configSchema = z
  .object({
    host: nonEmpty
      .refine((host) => LOOPBACK_HOSTS.includes(host), {
        message: `must be a loopback address (${LOOPBACK_HOSTS.join(", ")})`,
      })
      .default("127.0.0.1"),
    port: z.number().int().min(0).max(65535).default(7480),
    allowed_logins: z.array(nonEmpty).min(1),
    allowed_hosts: z.array(nonEmpty).default(["*.ts.net"]),
    recent: z
      .object({
        group: nonEmpty,
        clock_handle: nonEmpty.optional(),
      })
      .strict(),
    usage: z
      .object({
        days: z.number().int().min(1).max(90).default(7),
        homes: z
          .array(
            z
              .object({
                source: z.enum(["claude", "codex", "pi"]),
                dir: nonEmpty,
              })
              .strict(),
          )
          .default([]),
      })
      .strict()
      .default({ days: 7, homes: [] }),
    commands: z
      .object({
        bellhop: nonEmpty.default("bellhop"),
        hooklinesinker: nonEmpty.default("hooklinesinker"),
        callboard: nonEmpty.default("callboard"),
        rl: nonEmpty.default("rl"),
      })
      .strict()
      .prefault({}),
  })
  .strict();

function keyPath(path: readonly PropertyKey[]): string {
  return path
    .map((part, i) =>
      typeof part === "number" ? `[${part}]` : i === 0 ? String(part) : `.${String(part)}`,
    )
    .join("");
}

function describeIssue(issue: z.core.$ZodIssue): string {
  if (issue.code === "unrecognized_keys") {
    return issue.keys.map((key) => `unknown key: ${keyPath([...issue.path, key])}`).join("; ");
  }
  const where = issue.path.length > 0 ? keyPath(issue.path) : "config";
  return `${where}: ${issue.message}`;
}

export function expandHome(path: string, homeDir: string): string {
  if (path === "~") return homeDir;
  if (path.startsWith("~/")) return join(homeDir, path.slice(2));
  return path;
}

export function defaultConfigPath(
  env: Record<string, string | undefined>,
  homeDir: string,
): string {
  const base = env.XDG_CONFIG_HOME ? env.XDG_CONFIG_HOME : join(homeDir, ".config");
  return join(base, "lightbooth", "config.toml");
}

export function parseConfig(text: string, homeDir: string): Config {
  let raw: unknown;
  try {
    raw = parseToml(text);
  } catch (error) {
    throw new ConfigError(`invalid TOML: ${error instanceof Error ? error.message : error}`);
  }
  const parsed = configSchema.safeParse(raw);
  if (!parsed.success) {
    throw new ConfigError(parsed.error.issues.map(describeIssue).join("; "));
  }
  const c = parsed.data;
  return {
    // Node binds "localhost" to ::1 only on macOS, which `tailscale serve http://127.0.0.1:PORT` cannot reach.
    host: c.host === "localhost" ? "127.0.0.1" : c.host,
    port: c.port,
    allowedLogins: c.allowed_logins.map((login) => login.toLowerCase()),
    allowedHosts: c.allowed_hosts.map((host) => host.toLowerCase()),
    group: c.recent.group,
    clockHandle: c.recent.clock_handle ?? null,
    usageDays: c.usage.days,
    usageHomes: c.usage.homes.map((home) => ({
      source: home.source,
      dir: expandHome(home.dir, homeDir),
    })),
    commands: {
      bellhop: expandHome(c.commands.bellhop, homeDir),
      hooklinesinker: expandHome(c.commands.hooklinesinker, homeDir),
      callboard: expandHome(c.commands.callboard, homeDir),
      rl: expandHome(c.commands.rl, homeDir),
    },
  };
}
