import { type ChildProcess, spawn } from "node:child_process";
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { request } from "node:http";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterAll, describe, expect, test } from "vitest";
import type { FleetResponse } from "../../src/shared/api";

const root = resolve(import.meta.dirname, "../..");
const fixtures = resolve(root, "test/fixtures");
const tsx = resolve(root, "node_modules/.bin/tsx");
const work = mkdtempSync(join(tmpdir(), "lightbooth-main-"));
afterAll(() => rmSync(work, { recursive: true, force: true }));

function stub(name: string, byArgs: Record<string, string>): string {
  const path = join(work, name);
  const table = JSON.stringify(
    Object.fromEntries(Object.entries(byArgs).map(([args, file]) => [args, join(fixtures, file)])),
  );
  writeFileSync(
    path,
    `#!${process.execPath}
const table = ${table};
const file = table[process.argv.slice(2).join(" ")];
if (!file) { console.error("stub: unexpected args"); process.exit(9); }
process.stdout.write(require("node:fs").readFileSync(file, "utf8"));
`,
  );
  chmodSync(path, 0o755);
  return path;
}

function writeConfig(name: string, text: string): string {
  const path = join(work, name);
  writeFileSync(path, text);
  return path;
}

interface Exit {
  code: number | null;
  stdout: string;
  stderr: string;
}

function start(args: string[]): { child: ChildProcess; exit: Promise<Exit>; stderr: () => string } {
  const child = spawn(tsx, ["src/server/main.ts", ...args], {
    cwd: root,
    stdio: ["ignore", "pipe", "pipe"],
  });
  let stdout = "";
  let stderr = "";
  child.stdout?.on("data", (chunk: Buffer) => {
    stdout += chunk.toString("utf8");
  });
  child.stderr?.on("data", (chunk: Buffer) => {
    stderr += chunk.toString("utf8");
  });
  const exit = new Promise<Exit>((done) =>
    child.on("close", (code) => done({ code, stdout, stderr })),
  );
  return { child, exit, stderr: () => stderr };
}

function listeningPort(stderr: () => string, exit: Promise<Exit>): Promise<number> {
  return new Promise((done, reject) => {
    const timer = setInterval(() => {
      const match = stderr().match(/lightbooth listening on http:\/\/127\.0\.0\.1:(\d+)/);
      if (match?.[1]) {
        clearInterval(timer);
        done(Number(match[1]));
      }
    }, 50);
    exit.then(({ code }) => {
      clearInterval(timer);
      reject(new Error(`exited ${code} before listening: ${stderr()}`));
    });
  });
}

function statusWithHost(port: number, host: string): Promise<number> {
  return new Promise((done, reject) => {
    const req = request(
      {
        host: "127.0.0.1",
        port,
        path: "/api/fleet",
        headers: { Host: host, "Tailscale-User-Login": "you@example.com" },
      },
      (res) => {
        res.resume();
        done(res.statusCode ?? 0);
      },
    );
    req.on("error", reject);
    req.end();
  });
}

describe("main", () => {
  test("--version prints the package version and exits 0", async () => {
    const pkg = JSON.parse(readFileSync(resolve(root, "package.json"), "utf8")) as {
      version: string;
    };
    const { code, stdout } = await start(["--version"]).exit;
    expect(code).toBe(0);
    expect(stdout.trim()).toBe(`lightbooth ${pkg.version}`);
  }, 30_000);

  test("-h prints the usage and exits 0", async () => {
    const { code, stdout } = await start(["-h"]).exit;
    expect(code).toBe(0);
    expect(stdout).toMatch(/^usage: lightbooth /);
  }, 30_000);

  test("--config=FILE reads that file", async () => {
    const config = writeConfig(
      "equals.toml",
      'host = "0.0.0.0"\nallowed_logins = ["you@example.com"]\n[recent]\ngroup = "crew"\n',
    );
    const { code, stderr } = await start([`--config=${config}`]).exit;
    expect(code).toBe(2);
    expect(stderr).toContain("host: must be a loopback address");
  }, 30_000);

  test("an unknown argument exits 2 naming it", async () => {
    const { code, stderr } = await start(["--example-flag"]).exit;
    expect(code).toBe(2);
    expect(stderr).toContain("unexpected argument: --example-flag");
  }, 30_000);

  test("an unknown config key exits 2 naming the key", async () => {
    const config = writeConfig(
      "unknown.toml",
      'allowed_logins = ["you@example.com"]\nexample_key = 1\n[recent]\ngroup = "crew"\n',
    );
    const { code, stderr } = await start(["--config", config]).exit;
    expect(code).toBe(2);
    expect(stderr).toContain("unknown key: example_key");
  }, 30_000);

  test("a non-loopback host exits 2", async () => {
    const config = writeConfig(
      "host.toml",
      'host = "0.0.0.0"\nallowed_logins = ["you@example.com"]\n[recent]\ngroup = "crew"\n',
    );
    const { code, stderr } = await start(["--config", config]).exit;
    expect(code).toBe(2);
    expect(stderr).toContain("host: must be a loopback address");
  }, 30_000);

  test("a usage home that does not exist exits 2", async () => {
    const config = writeConfig(
      "home.toml",
      `allowed_logins = ["you@example.com"]
[recent]
group = "crew"
[[usage.homes]]
source = "codex"
dir = "${join(work, "example-missing")}"
`,
    );
    const { code, stderr } = await start(["--config", config]).exit;
    expect(code).toBe(2);
    expect(stderr).toContain("usage home is not a directory");
  }, 30_000);

  test("port 0 logs the bound port, serves /api/fleet, and SIGTERM exits 0", async () => {
    const bellhop = stub("bellhop", {
      "agents --json": "bellhop-agents.json",
      "sessions --json": "bellhop-sessions.json",
    });
    const hooklinesinker = stub("hooklinesinker", {
      "sessions --json": "hls-sessions.json",
      "doctor --json": "hls-doctor.json",
    });
    const config = writeConfig(
      "stub.toml",
      `port = 0
allowed_logins = ["you@example.com"]
[recent]
group = "crew"
[commands]
bellhop = "${bellhop}"
hooklinesinker = "${hooklinesinker}"
callboard = "${join(work, "example-callboard")}"
rl = "${join(work, "example-rl")}"
`,
    );
    const server = start(["--config", config]);
    try {
      const port = await listeningPort(server.stderr, server.exit);
      expect(server.stderr()).toContain("preflight bellhop: found");
      expect(server.stderr()).toContain("preflight rl: missing");

      const res = await fetch(`http://127.0.0.1:${port}/api/fleet`, {
        headers: { "Tailscale-User-Login": "you@example.com" },
      });
      expect(res.status).toBe(200);
      const body = (await res.json()) as FleetResponse;
      expect(body.stewards.ok && body.stewards.data.map((s) => s.name)).toEqual([
        "alpha",
        "beta",
        "gamma",
      ]);
      expect(body.health.ok).toBe(true);

      const anonymous = await fetch(`http://127.0.0.1:${port}/api/fleet`);
      expect(anonymous.status).toBe(403);
      expect(await statusWithHost(port, "evil.example")).toBe(403);
      expect(await statusWithHost(port, `localhost:${port}`)).toBe(200);

      server.child.kill("SIGTERM");
      expect((await server.exit).code).toBe(0);
    } finally {
      server.child.kill("SIGKILL");
    }
  }, 30_000);
});
