import { accessSync, constants, readFileSync, realpathSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { basename, delimiter, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { serve } from "@hono/node-server";
import { createApp } from "./app";
import { type Config, ConfigError, defaultConfigPath, expandHome, parseConfig } from "./config";
import { replaceHome } from "./errors";
import { createRunner } from "./run";
import { VERSION } from "./version";

const USAGE = `usage: lightbooth [--config FILE] [--version] [--help]

Serves a read-only view of a Slime Mold fleet on a loopback port.

  --config FILE  config file (default: $XDG_CONFIG_HOME/lightbooth/config.toml
                 or ~/.config/lightbooth/config.toml); --config=FILE also works
  --version      print the version and exit
  -h, --help     print this help and exit

The bin/lightbooth launcher runs node from PATH, or LIGHTBOOTH_NODE if set.
Exit codes: 0 on success or shutdown, 1 if the server fails (such as a port
in use), 2 for bad arguments or an invalid config.`;

const DEFAULT_USAGE_HOMES = { claude: "~/.claude", codex: "~/.codex", pi: "~/.pi/agent" };
const SHUTDOWN_DEADLINE_MS = 5_000;
const MAX_CONCURRENT_COMMANDS = 4;
const MAX_OUTPUT_BYTES = 16 * 1024 * 1024;

const log = (line: string): void => {
  process.stderr.write(`${line}\n`);
};

function fatal(message: string, code: number): never {
  log(`lightbooth: ${message}`);
  process.exit(code);
}

type Args = { kind: "help" } | { kind: "version" } | { kind: "run"; config: string | null };

function parseArgs(argv: readonly string[]): Args | { kind: "error"; message: string } {
  let config: string | null = null;
  let version = false;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i] ?? "";
    if (arg === "--help" || arg === "-h") return { kind: "help" };
    if (arg === "--version") {
      version = true;
      continue;
    }
    const value =
      arg === "--config" ? argv[++i] : arg.startsWith("--config=") ? arg.slice(9) : null;
    if (value === null) return { kind: "error", message: `unexpected argument: ${arg}` };
    if (value === undefined || value === "") {
      return { kind: "error", message: "--config needs a FILE" };
    }
    if (config !== null) return { kind: "error", message: "--config given more than once" };
    config = value;
  }
  return version ? { kind: "version" } : { kind: "run", config };
}

function realDir(path: string): string | null {
  try {
    return statSync(path).isDirectory() ? realpathSync(path) : null;
  } catch {
    return null;
  }
}

function realOrSelf(path: string): string {
  try {
    return realpathSync(path);
  } catch {
    return path;
  }
}

function usageHomeProblem(config: Config, homeDir: string): string | null {
  const shown = (path: string) => replaceHome(path, homeDir);
  const resolved = config.usageHomes.map((home) => ({ ...home, real: realDir(home.dir) }));
  const missing = resolved.find((home) => home.real === null);
  if (missing) return `usage home is not a directory: ${shown(missing.dir)}`;
  const reals = resolved.map((home) => home.real);
  const duplicate = resolved.find((home, i) => reals.indexOf(home.real) !== i);
  if (duplicate) return `usage homes resolve to the same directory: ${shown(duplicate.dir)}`;
  const isDefault = resolved.find(
    (home) => home.real === realOrSelf(expandHome(DEFAULT_USAGE_HOMES[home.source], homeDir)),
  );
  if (isDefault) {
    return `usage home ${shown(isDefault.dir)} is the default ${isDefault.source} home, which is already counted`;
  }
  return null;
}

function resolveCommand(command: string, path: string | undefined): string | null {
  const candidates = command.includes("/")
    ? [command]
    : (path ?? "")
        .split(delimiter)
        .filter((dir) => dir.length > 0)
        .map((dir) => join(dir, command));
  return (
    candidates.find((candidate) => {
      try {
        accessSync(candidate, constants.X_OK);
        return statSync(candidate).isFile();
      } catch {
        return false;
      }
    }) ?? null
  );
}

function webRootOf(moduleUrl: string): string | null {
  const here = fileURLToPath(moduleUrl);
  return basename(here) === "server.mjs" ? join(dirname(here), "web") : null;
}

function loadConfig(configArg: string | null, homeDir: string): Config {
  const path =
    configArg === null ? defaultConfigPath(process.env, homeDir) : expandHome(configArg, homeDir);
  let text: string;
  try {
    text = readFileSync(path, "utf8");
  } catch (error) {
    const code = (error as { code?: unknown }).code;
    fatal(`cannot read config ${replaceHome(path, homeDir)}: ${code ?? error}`, 2);
  }
  try {
    return parseConfig(text, homeDir);
  } catch (error) {
    if (error instanceof ConfigError) {
      fatal(`config error in ${replaceHome(path, homeDir)}: ${error.message}`, 2);
    }
    throw error;
  }
}

function main(argv: readonly string[]): void {
  const args = parseArgs(argv);
  if (args.kind === "help") {
    console.log(USAGE);
    return;
  }
  if (args.kind === "version") {
    console.log(`lightbooth ${VERSION}`);
    return;
  }
  if (args.kind === "error") fatal(`${args.message}\n${USAGE}`, 2);

  const homeDir = homedir();
  const config = loadConfig(args.config, homeDir);
  const homeProblem = usageHomeProblem(config, homeDir);
  if (homeProblem !== null) fatal(`config error: ${homeProblem}`, 2);

  for (const [name, command] of Object.entries(config.commands)) {
    const found = resolveCommand(command, process.env.PATH);
    log(
      found === null
        ? `preflight ${name}: missing (${replaceHome(command, homeDir)})`
        : `preflight ${name}: found (${replaceHome(found, homeDir)})`,
    );
  }

  const runner = createRunner({
    maxConcurrent: MAX_CONCURRENT_COMMANDS,
    maxOutputBytes: MAX_OUTPUT_BYTES,
  });
  const app = createApp({
    config,
    runner,
    now: Date.now,
    webRoot: webRootOf(import.meta.url),
    log,
    homeDir,
  });
  const urlHost = config.host.includes(":") ? `[${config.host}]` : config.host;
  const server = serve({ fetch: app.fetch, hostname: config.host, port: config.port }, (info) =>
    log(`lightbooth listening on http://${urlHost}:${info.port}`),
  );

  server.on("error", (error: NodeJS.ErrnoException) => {
    if (error.code === "EADDRINUSE") fatal(`port ${config.port} on ${config.host} is in use`, 1);
    fatal(`server error: ${error.message}`, 1);
  });

  const shutdown = (): void => {
    runner.shutdown();
    setTimeout(() => process.exit(0), SHUTDOWN_DEADLINE_MS).unref();
    server.close(() => process.exit(0));
    if ("closeAllConnections" in server) server.closeAllConnections();
  };
  process.once("SIGTERM", shutdown);
  process.once("SIGINT", shutdown);
}

main(process.argv.slice(2));
