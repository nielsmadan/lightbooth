import { basename, delimiter, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { type Config, ConfigError, defaultConfigPath, LOOPBACK_HOSTS, parseConfig } from "./config";
import { expandHome, replaceHome } from "./paths";
import { VERSION } from "./version";

export const USAGE = `usage: lightbooth [--config FILE] [--version] [--help]

Serves a view of a Slime Mold fleet on a loopback port.

  --config FILE  config file (default: $XDG_CONFIG_HOME/lightbooth/config.toml
                 or ~/.config/lightbooth/config.toml); --config=FILE also works
  --version      print the version and exit
  -h, --help     print this help and exit

The bin/lightbooth launcher runs node from PATH, or LIGHTBOOTH_NODE if set.
Exit codes: 0 on success or shutdown, 1 if the server fails (such as a port
in use), 2 for bad arguments or an invalid config.`;

type Args =
  | { kind: "help" }
  | { kind: "version" }
  | { kind: "run"; config: string | null }
  | { kind: "error"; message: string };

export function parseArgs(argv: readonly string[]): Args {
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

export interface StartupEnv {
  homeDir: string;
  env: Record<string, string | undefined>;
  readFile: (path: string) => string;
  allowDevPort?: boolean;
}

export type Startup =
  | { kind: "print"; text: string }
  | { kind: "fail"; code: number; message: string }
  | { kind: "run"; config: Config };

const configFailure = (message: string): Startup => ({ kind: "fail", code: 2, message });

export function loadConfig(configArg: string | null, io: StartupEnv): Startup {
  const path =
    configArg === null ? defaultConfigPath(io.env, io.homeDir) : expandHome(configArg, io.homeDir);
  const shown = replaceHome(path, io.homeDir);
  let text: string;
  try {
    text = io.readFile(path);
  } catch (error) {
    const code = (error as { code?: unknown }).code;
    return configFailure(`cannot read config ${shown}: ${code ?? error}`);
  }
  let config: Config;
  try {
    config = parseConfig(text, io.homeDir);
  } catch (error) {
    if (error instanceof ConfigError)
      return configFailure(`config error in ${shown}: ${error.message}`);
    throw error;
  }
  const devPort = io.allowDevPort ? io.env.LIGHTBOOTH_DEV_PORT : undefined;
  if (devPort !== undefined && devPort !== "") {
    if (!/^\d+$/.test(devPort)) {
      return configFailure("LIGHTBOOTH_DEV_PORT must be an integer between 0 and 65535");
    }
    const port = Number(devPort);
    if (!Number.isInteger(port) || port < 0 || port > 65535) {
      return configFailure("LIGHTBOOTH_DEV_PORT must be an integer between 0 and 65535");
    }
    return { kind: "run", config: { ...config, port } };
  }
  return { kind: "run", config };
}

export function startup(argv: readonly string[], io: StartupEnv): Startup {
  const args = parseArgs(argv);
  if (args.kind === "help") return { kind: "print", text: USAGE };
  if (args.kind === "version") return { kind: "print", text: `lightbooth ${VERSION}` };
  if (args.kind === "error") return { kind: "fail", code: 2, message: `${args.message}\n${USAGE}` };
  return loadConfig(args.config, io);
}

export function resolveCommand(
  executable: string,
  path: string | undefined,
  isExecutableFile: (candidate: string) => boolean,
): string | null {
  const candidates = executable.includes("/")
    ? [executable]
    : (path ?? "")
        .split(delimiter)
        .filter((dir) => dir.length > 0)
        .map((dir) => join(dir, executable));
  return candidates.find(isExecutableFile) ?? null;
}

export function preflightLines(
  commands: Config["commands"],
  io: { homeDir: string; path: string | undefined; isExecutableFile: (path: string) => boolean },
): string[] {
  return Object.entries(commands).map(([name, executable]) => {
    const found = resolveCommand(executable, io.path, io.isExecutableFile);
    return found === null
      ? `preflight ${name}: missing (${replaceHome(executable, io.homeDir)})`
      : `preflight ${name}: found (${replaceHome(found, io.homeDir)})`;
  });
}

export function authModeLine(config: Config): string | null {
  return config.auth === "local"
    ? `WARNING: auth = "local": no login check; any request from a loopback peer with a loopback Host (${LOOPBACK_HOSTS.join(", ")}) is served; allowed_logins and allowed_hosts are ignored if set`
    : null;
}

export function serverErrorMessage(error: NodeJS.ErrnoException, config: Config): string {
  return error.code === "EADDRINUSE"
    ? `port ${config.port} on ${config.bind} is in use`
    : `server error: ${error.message}`;
}

export function listeningLine(bind: string, port: number): string {
  const urlHost = bind.includes(":") ? `[${bind}]` : bind;
  return `lightbooth listening on http://${urlHost}:${port}`;
}

export function webRootOf(moduleUrl: string): string | null {
  const here = fileURLToPath(moduleUrl);
  return basename(here) === "server.mjs" ? join(dirname(here), "web") : null;
}
