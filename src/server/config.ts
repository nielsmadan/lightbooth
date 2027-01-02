import { join } from "node:path";
import { parse as parseToml } from "smol-toml";
import { z } from "zod";
import { expandHome } from "./paths";
import { camelKeys, orNull } from "./schema";

export class ConfigError extends Error {
  override name = "ConfigError";
}

export const LOOPBACK_HOSTS = ["127.0.0.1", "::1", "localhost"];

const nonEmpty = z.string().min(1);

const AUTH_MODES = ["tailscale", "local"] as const;

function configSchema(homeDir: string) {
  const path = nonEmpty.transform((value) => expandHome(value, homeDir));
  const lowercase = nonEmpty.transform((value) => value.toLowerCase());
  const common = {
    bind: nonEmpty
      .refine((bind) => LOOPBACK_HOSTS.includes(bind), {
        message: `must be a loopback address (${LOOPBACK_HOSTS.join(", ")})`,
      })
      .default("127.0.0.1")
      // Node binds "localhost" to ::1 only on macOS, which `tailscale serve http://127.0.0.1:PORT` cannot reach.
      .transform((bind) => (bind === "localhost" ? "127.0.0.1" : bind)),
    port: z.number().int().min(0).max(65535).default(7480),
    recent: camelKeys(
      z
        .object({ group: orNull(nonEmpty), clock_handle: orNull(nonEmpty) })
        .strict()
        .prefault({}),
    ),
    usage: z
      .object({
        enabled: z.boolean().default(true),
        // Accepted and ignored, so a config that still sets them loads.
        days: z.unknown().optional(),
        homes: z.unknown().optional(),
      })
      .strict()
      .prefault({})
      .transform(({ enabled }) => ({ enabled })),
    limits: z
      .object({ enabled: z.boolean().default(false) })
      .strict()
      .prefault({}),
    standards: z
      .object({ enabled: z.boolean().default(false) })
      .strict()
      .prefault({}),
    models: z
      .object({ enabled: z.boolean().default(false) })
      .strict()
      .prefault({}),
    controls: z
      .object({ enabled: z.boolean().default(false) })
      .strict()
      .prefault({}),
    commands: z
      .object({
        bellhop: path.default("bellhop"),
        hooklinesinker: path.default("hooklinesinker"),
        callboard: path.default("callboard"),
        ringleader: path.default("rl"),
        slimemold: path.default("slimemold"),
      })
      .strict()
      .prefault({}),
  };
  const tailscale = camelKeys(
    z
      .object({
        auth: z.literal("tailscale").default("tailscale"),
        allowed_logins: z.array(lowercase).min(1),
        allowed_hosts: z.array(lowercase).default(["*.ts.net"]),
        ...common,
      })
      .strict(),
  );
  const local = z
    .object({
      auth: z.literal("local"),
      allowed_logins: z.array(z.string()).optional(),
      allowed_hosts: z.array(z.string()).optional(),
      ...common,
    })
    .strict()
    .transform(({ allowed_logins, allowed_hosts, ...rest }) => rest);
  return z.discriminatedUnion("auth", [tailscale, local], {
    error: `must be one of ${AUTH_MODES.map((mode) => `"${mode}"`).join(", ")}`,
  });
}

export type Config = z.output<ReturnType<typeof configSchema>>;

function keyPath(path: readonly PropertyKey[]): string {
  return path
    .map((part, i) =>
      typeof part === "number" ? `[${part}]` : i === 0 ? String(part) : `.${String(part)}`,
    )
    .join("");
}

const RENAMED_KEYS: Record<string, string> = {
  host: "bind",
  "commands.rl": "ringleader",
};

function unknownKey(path: readonly PropertyKey[]): string {
  const renamed = RENAMED_KEYS[path.filter((part) => typeof part !== "number").join(".")];
  return `unknown key: ${keyPath(path)}${renamed ? ` (renamed to ${renamed})` : ""}`;
}

function describeIssue(issue: z.core.$ZodIssue): string {
  if (issue.code === "unrecognized_keys") {
    return issue.keys.map((key) => unknownKey([...issue.path, key])).join("; ");
  }
  const where = issue.path.length > 0 ? keyPath(issue.path) : "config";
  return `${where}: ${issue.message}`;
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
  const parsed = configSchema(homeDir).safeParse(raw);
  if (!parsed.success) {
    throw new ConfigError(parsed.error.issues.map(describeIssue).join("; "));
  }
  return parsed.data;
}
