import { type ChildProcess, spawn } from "node:child_process";
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { request } from "node:http";
import { type AddressInfo, createServer } from "node:net";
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

// Runs the server in its own process group and kills that group when the test
// run's stdin closes, so no server outlives a run that is stopped midway.
const launcher = join(work, "watchdog");
writeFileSync(
  launcher,
  `#!${process.execPath}
const { spawn } = require("node:child_process");
const child = spawn(process.argv[2], process.argv.slice(3), {
  stdio: ["ignore", "inherit", "inherit"],
});
function killGroup() {
  try {
    process.kill(-process.pid, "SIGKILL");
  } catch {}
}
process.stdin.on("end", () => {
  killGroup();
  process.exit(0);
});
process.stdin.resume();
for (const signal of ["SIGTERM", "SIGINT", "SIGHUP"]) {
  process.on(signal, () => child.kill(signal));
}
child.on("error", () => process.exit(126));
child.on("exit", (code, signal) =>
  process.exit(signal ? 128 + require("node:os").constants.signals[signal] : code),
);
`,
);
chmodSync(launcher, 0o755);

function killGroup(child: ChildProcess): void {
  if (child.pid === undefined) return;
  try {
    process.kill(-child.pid, "SIGKILL");
  } catch (error) {
    // macOS reports EPERM instead of ESRCH for a group whose members are all zombies.
    const code = (error as NodeJS.ErrnoException).code;
    if (code !== "ESRCH" && code !== "EPERM") throw error;
  }
}

interface Exit {
  code: number | null;
  stdout: string;
  stderr: string;
}

function start(args: string[]): { child: ChildProcess; exit: Promise<Exit>; stderr: () => string } {
  const child = spawn(launcher, [tsx, "src/server/main.ts", ...args], {
    cwd: root,
    stdio: ["pipe", "pipe", "pipe"],
    detached: true,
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

  test("an invalid config exits 2 with the error on stderr", async () => {
    const config = writeConfig(
      "bind.toml",
      'bind = "0.0.0.0"\nallowed_logins = ["you@example.com"]\n[recent]\ngroup = "crew"\n',
    );
    const { code, stderr } = await start([`--config=${config}`]).exit;
    expect(code).toBe(2);
    expect(stderr).toContain("lightbooth: config error in ");
    expect(stderr).toContain("bind: must be a loopback address");
  }, 30_000);

  test("a port in use exits 1", async () => {
    const taken = createServer();
    await new Promise<void>((done) => taken.listen(0, "127.0.0.1", done));
    try {
      const { port } = taken.address() as AddressInfo;
      const config = writeConfig(
        "taken.toml",
        `port = ${port}\nallowed_logins = ["you@example.com"]\n[recent]\ngroup = "crew"\n`,
      );
      const { code, stderr } = await start(["--config", config]).exit;
      expect(code).toBe(1);
      expect(stderr).toContain(`lightbooth: port ${port} on 127.0.0.1 is in use`);
    } finally {
      taken.close();
    }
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
ringleader = "${join(work, "example-rl")}"
`,
    );
    const server = start(["--config", config]);
    try {
      const port = await listeningPort(server.stderr, server.exit);
      expect(server.stderr()).toContain(`preflight bellhop: found (${bellhop})`);
      expect(server.stderr()).toContain(
        `preflight ringleader: missing (${join(work, "example-rl")})`,
      );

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
      killGroup(server.child);
    }
  }, 30_000);
});
