import { accessSync, constants, readFileSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { serve } from "@hono/node-server";
import { getConnInfo } from "@hono/node-server/conninfo";
import { createApp } from "./app";
import type { Config } from "./config";
import { newPageToken } from "./controls";
import { createSourceRunners, SOURCE_SLOTS } from "./run";
import {
  authModeLine,
  listeningLine,
  preflightLines,
  type StartupEnv,
  serverErrorMessage,
  startup,
  webRootOf,
} from "./startup";

const SHUTDOWN_DEADLINE_MS = 5_000;

const log = (line: string): void => {
  process.stderr.write(`${line}\n`);
};

function fatal(message: string, code: number): never {
  log(`lightbooth: ${message}`);
  process.exit(code);
}

function isExecutableFile(path: string): boolean {
  try {
    accessSync(path, constants.X_OK);
    return statSync(path).isFile();
  } catch {
    return false;
  }
}

function startupEnv(homeDir: string): StartupEnv {
  return {
    homeDir,
    env: process.env,
    readFile: (path) => readFileSync(path, "utf8"),
    allowDevPort: webRootOf(import.meta.url) === null,
  };
}

function serveApp(config: Config, homeDir: string): void {
  const { runners, shutdown: stopRunners } = createSourceRunners(SOURCE_SLOTS);
  const app = createApp({
    config,
    runners,
    peerAddress: (c) => getConnInfo(c).remote.address,
    now: Date.now,
    webRoot: webRootOf(import.meta.url),
    pageToken: newPageToken(),
    timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    log,
    homeDir,
  });
  const server = serve({ fetch: app.fetch, hostname: config.bind, port: config.port }, (info) =>
    log(listeningLine(config.bind, info.port)),
  );
  server.on("error", (error: NodeJS.ErrnoException) => fatal(serverErrorMessage(error, config), 1));

  const shutdown = (): void => {
    stopRunners();
    setTimeout(() => process.exit(0), SHUTDOWN_DEADLINE_MS).unref();
    server.close(() => process.exit(0));
    if ("closeAllConnections" in server) server.closeAllConnections();
  };
  process.once("SIGTERM", shutdown);
  process.once("SIGINT", shutdown);
}

function main(argv: readonly string[]): void {
  const homeDir = homedir();
  const outcome = startup(argv, startupEnv(homeDir));
  if (outcome.kind === "print") {
    console.log(outcome.text);
    return;
  }
  if (outcome.kind === "fail") fatal(outcome.message, outcome.code);
  const lines = preflightLines(outcome.config.commands, {
    homeDir,
    path: process.env.PATH,
    isExecutableFile,
  });
  for (const line of lines) log(line);
  const authLine = authModeLine(outcome.config);
  if (authLine !== null) log(authLine);
  serveApp(outcome.config, homeDir);
}

main(process.argv.slice(2));
