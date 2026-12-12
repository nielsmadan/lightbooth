import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, test } from "vitest";
import { parseConfig } from "../../src/server/config";
import {
  authModeLine,
  listeningLine,
  preflightLines,
  resolveCommand,
  type StartupEnv,
  serverErrorMessage,
  startup,
  USAGE,
  webRootOf,
} from "../../src/server/startup";

const homeDir = "/opt/example/home";
const minimal = 'allowed_logins = ["you@example.com"]\n[recent]\ngroup = "crew"\n';

function env(files: Record<string, string>, dirs: Record<string, string> = {}): StartupEnv {
  return {
    homeDir,
    env: {},
    readFile: (path) => {
      const text = files[path];
      if (text === undefined) throw Object.assign(new Error("no such file"), { code: "ENOENT" });
      return text;
    },
    resolveDir: (path) => dirs[path] ?? null,
  };
}

const defaultPath = `${homeDir}/.config/lightbooth/config.toml`;

describe("startup", () => {
  test("--help and -h print the usage", () => {
    expect(startup(["--help"], env({}))).toEqual({ kind: "print", text: USAGE });
    expect(startup(["--config", "x", "-h"], env({}))).toEqual({ kind: "print", text: USAGE });
  });

  test("--version prints the package version", () => {
    const pkg = JSON.parse(
      readFileSync(resolve(import.meta.dirname, "../../package.json"), "utf8"),
    ) as { version: string };
    expect(startup(["--version"], env({}))).toEqual({
      kind: "print",
      text: `lightbooth ${pkg.version}`,
    });
  });

  test.each([
    [["--example-flag"], "unexpected argument: --example-flag"],
    [["--config"], "--config needs a FILE"],
    [["--config="], "--config needs a FILE"],
    [["--config", "a", "--config=b"], "--config given more than once"],
  ])("bad arguments %j exit 2 with the usage", (argv, message) => {
    expect(startup(argv, env({}))).toEqual({
      kind: "fail",
      code: 2,
      message: `${message}\n${USAGE}`,
    });
  });

  test("without --config it reads the default path", () => {
    const outcome = startup([], env({ [defaultPath]: minimal }));
    expect(outcome.kind === "run" && outcome.config.recent.group).toBe("crew");
  });

  test("XDG_CONFIG_HOME moves the default path", () => {
    const io = { ...env({ "/opt/example/xdg/lightbooth/config.toml": minimal }) };
    const outcome = startup([], { ...io, env: { XDG_CONFIG_HOME: "/opt/example/xdg" } });
    expect(outcome.kind).toBe("run");
  });

  test("--config=FILE expands ~ and reads that file", () => {
    const outcome = startup(
      ["--config=~/example.toml"],
      env({ [`${homeDir}/example.toml`]: minimal }),
    );
    expect(outcome).toEqual({ kind: "run", config: parseConfig(minimal, homeDir) });
  });

  test("an unreadable config exits 2 naming the path and the error code", () => {
    expect(startup(["--config", `${homeDir}/missing.toml`], env({}))).toEqual({
      kind: "fail",
      code: 2,
      message: "cannot read config ~/missing.toml: ENOENT",
    });
  });

  test("an invalid config exits 2 naming the file and the key", () => {
    const files = { "/opt/example/bad.toml": `bind = "0.0.0.0"\n${minimal}` };
    expect(startup(["--config", "/opt/example/bad.toml"], env(files))).toEqual({
      kind: "fail",
      code: 2,
      message:
        "config error in /opt/example/bad.toml: bind: must be a loopback address (127.0.0.1, ::1, localhost)",
    });
  });

  test("an unknown config key exits 2 naming the key", () => {
    const files = { [defaultPath]: `example_key = 1\n${minimal}` };
    const outcome = startup([], env(files));
    expect(outcome.kind === "fail" && outcome.message).toBe(
      "config error in ~/.config/lightbooth/config.toml: unknown key: example_key",
    );
  });

  const withHomes = (homes: [string, string][]) =>
    minimal +
    homes.map(([h, dir]) => `[[usage.homes]]\nharness = "${h}"\ndir = "${dir}"\n`).join("");

  test("a usage home that is not a directory exits 2", () => {
    const files = { [defaultPath]: withHomes([["codex", "/opt/example/missing"]]) };
    expect(startup([], env(files))).toEqual({
      kind: "fail",
      code: 2,
      message: "config error: usage home is not a directory: /opt/example/missing",
    });
  });

  test("two usage homes resolving to one directory exit 2", () => {
    const files = {
      [defaultPath]: withHomes([
        ["codex", "/opt/example/a"],
        ["claude", "/opt/example/b"],
      ]),
    };
    const dirs = { "/opt/example/a": "/opt/example/real", "/opt/example/b": "/opt/example/real" };
    expect(startup([], env(files, dirs))).toEqual({
      kind: "fail",
      code: 2,
      message: "config error: usage homes resolve to the same directory: /opt/example/b",
    });
  });

  test("a usage home equal to the default home exits 2", () => {
    const files = { [defaultPath]: withHomes([["claude", "~/.claude"]]) };
    const dirs = { [`${homeDir}/.claude`]: `${homeDir}/.claude` };
    expect(startup([], env(files, dirs))).toEqual({
      kind: "fail",
      code: 2,
      message:
        "config error: usage home ~/.claude is the default claude home, which is already counted",
    });
  });
});

describe("preflight", () => {
  const executables = new Set(["/opt/example/bin/bellhop", `${homeDir}/bin/rl`]);
  const isExecutableFile = (path: string) => executables.has(path);

  test("a bare name is searched on PATH in order", () => {
    expect(resolveCommand("bellhop", "/opt/example/none:/opt/example/bin", isExecutableFile)).toBe(
      "/opt/example/bin/bellhop",
    );
    expect(resolveCommand("bellhop", undefined, isExecutableFile)).toBeNull();
  });

  test("a path is used as is", () => {
    expect(resolveCommand(`${homeDir}/bin/rl`, "/opt/example/bin", isExecutableFile)).toBe(
      `${homeDir}/bin/rl`,
    );
  });

  test("one found or missing line per configured command, home replaced", () => {
    const config = parseConfig(`${minimal}[commands]\nringleader = "~/bin/rl"\n`, homeDir);
    expect(
      preflightLines(config.commands, { homeDir, path: "/opt/example/bin", isExecutableFile }),
    ).toEqual([
      "preflight bellhop: found (/opt/example/bin/bellhop)",
      "preflight hooklinesinker: missing (hooklinesinker)",
      "preflight callboard: missing (callboard)",
      "preflight ringleader: found (~/bin/rl)",
      "preflight slimemold: missing (slimemold)",
    ]);
  });
});

describe("server", () => {
  const config = parseConfig(`bind = "::1"\nport = 7480\n${minimal}`, homeDir);

  test("a port in use names the port and bind address", () => {
    const error = Object.assign(new Error("listen EADDRINUSE"), { code: "EADDRINUSE" });
    expect(serverErrorMessage(error, config)).toBe("port 7480 on ::1 is in use");
  });

  test("another server error keeps its message", () => {
    expect(serverErrorMessage(new Error("listen EACCES"), config)).toBe(
      "server error: listen EACCES",
    );
  });

  test("local mode announces itself and what it accepts", () => {
    const local = parseConfig('auth = "local"\n[recent]\ngroup = "crew"\n', homeDir);
    expect(authModeLine(local)).toBe(
      'WARNING: auth = "local": no login check; any request from a loopback peer with a loopback Host (127.0.0.1, ::1, localhost) is served; allowed_logins and allowed_hosts are ignored if set',
    );
  });

  test("tailscale mode adds no auth line", () => {
    expect(authModeLine(config)).toBeNull();
  });

  test("the listening line brackets an IPv6 bind address", () => {
    expect(listeningLine("::1", 7480)).toBe("lightbooth listening on http://[::1]:7480");
    expect(listeningLine("127.0.0.1", 0)).toBe("lightbooth listening on http://127.0.0.1:0");
  });

  test("the web root sits beside the bundled server only", () => {
    expect(webRootOf("file:///opt/example/lib/server.mjs")).toBe("/opt/example/lib/web");
    expect(webRootOf("file:///opt/example/src/server/main.ts")).toBeNull();
  });
});
