import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, test } from "vitest";
import { createRunner } from "../../src/server/run";

const node = process.execPath;
const scratch = mkdtempSync(join(tmpdir(), "lightbooth-run-"));
afterAll(() => rmSync(scratch, { recursive: true, force: true }));

const script = (code: string) => ({ command: node, args: ["-e", code] });

function processExists(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

function withGrandchild(pidFile: string): string {
  return [
    "const { spawn } = require('node:child_process');",
    "const c = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' });",
    `require('node:fs').writeFileSync(${JSON.stringify(pidFile)}, String(c.pid));`,
    "setInterval(() => {}, 1000);",
  ].join("\n");
}

async function waitFor(condition: () => boolean, deadlineMs: number): Promise<boolean> {
  const end = Date.now() + deadlineMs;
  while (Date.now() < end) {
    if (condition()) return true;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  return condition();
}

describe("createRunner", () => {
  test("resolves a non-zero exit with its code and output", async () => {
    const run = createRunner({ maxConcurrent: 4, maxOutputBytes: 1024 });
    const result = await run({
      ...script("process.stdout.write('out'); process.stderr.write('bad\\n'); process.exit(3)"),
      timeoutMs: 10_000,
    });
    expect(result).toEqual({ exitCode: 3, stdout: "out", stderr: "bad\n" });
  });

  test("merges env and removes keys mapped to undefined", async () => {
    process.env.LIGHTBOOTH_TEST_REMOVED = "present";
    try {
      const run = createRunner({ maxConcurrent: 4, maxOutputBytes: 1024 });
      const result = await run({
        ...script(
          "process.stdout.write(JSON.stringify([process.env.LIGHTBOOTH_TEST_ADDED, process.env.LIGHTBOOTH_TEST_REMOVED ?? 'gone']))",
        ),
        env: { LIGHTBOOTH_TEST_ADDED: "added", LIGHTBOOTH_TEST_REMOVED: undefined },
        timeoutMs: 10_000,
      });
      expect(JSON.parse(result.stdout)).toEqual(["added", "gone"]);
    } finally {
      delete process.env.LIGHTBOOTH_TEST_REMOVED;
    }
  });

  test("a timeout rejects and kills the whole process group", async () => {
    const pidFile = join(scratch, "grandchild.pid");
    const run = createRunner({ maxConcurrent: 4, maxOutputBytes: 1024 });
    const pending = run({ ...script(withGrandchild(pidFile)), timeoutMs: 4_000 });
    expect(await waitFor(() => existsSync(pidFile), 4_000)).toBe(true);
    await expect(pending).rejects.toMatchObject({ code: "ETIMEDOUT" });
    const grandchild = Number(readFileSync(pidFile, "utf8"));
    expect(grandchild).toBeGreaterThan(0);
    expect(await waitFor(() => !processExists(grandchild), 3_000)).toBe(true);
  }, 15_000);

  test("time spent queued for a slot counts against the timeout", async () => {
    const run = createRunner({ maxConcurrent: 1, maxOutputBytes: 1024 });
    const hung = run({ ...script("setInterval(() => {}, 1000)"), timeoutMs: 10_000 });
    const started = Date.now();
    await expect(run({ ...script("console.log('ran')"), timeoutMs: 300 })).rejects.toMatchObject({
      code: "ETIMEDOUT",
    });
    expect(Date.now() - started).toBeLessThan(5_000);
    run.shutdown();
    expect((await hung).exitCode).toBe(137);
  }, 15_000);

  test("a queue timeout reports waiting for a slot and does not leak the slot", async () => {
    const run = createRunner({ maxConcurrent: 1, maxOutputBytes: 1024 });
    const first = run({ ...script("setTimeout(() => {}, 700)"), timeoutMs: 10_000 });
    await expect(run({ ...script("console.log('x')"), timeoutMs: 200 })).rejects.toThrow(
      /waiting for a runner slot/,
    );
    await first;
    const third = await run({ ...script("process.stdout.write('third')"), timeoutMs: 5_000 });
    expect(third.stdout).toBe("third");
  }, 15_000);

  test("a command that queued runs only for the time left of its original deadline", async () => {
    const run = createRunner({ maxConcurrent: 1, maxOutputBytes: 1024 });
    const first = run({ ...script("setTimeout(() => {}, 1000)"), timeoutMs: 10_000 });
    const started = Date.now();
    const queued = run({ ...script("setInterval(() => {}, 1000)"), timeoutMs: 1_500 });
    await first;
    await expect(queued).rejects.toThrow(/timed out after 1500 ms$/);
    expect(Date.now() - started).toBeLessThan(2_400);
  }, 15_000);

  test("output over the limit rejects", async () => {
    const run = createRunner({ maxConcurrent: 4, maxOutputBytes: 1024 });
    await expect(
      run({ ...script("process.stdout.write('x'.repeat(10000))"), timeoutMs: 10_000 }),
    ).rejects.toMatchObject({ code: "EMAXBUFFER" });
  });

  test("a missing command rejects with ENOENT", async () => {
    const run = createRunner({ maxConcurrent: 4, maxOutputBytes: 1024 });
    await expect(
      run({ command: join(scratch, "no-such-command"), args: [], timeoutMs: 10_000 }),
    ).rejects.toMatchObject({ code: "ENOENT" });
  });

  test("with maxConcurrent 2 a third command starts only after one finishes", async () => {
    const dir = join(scratch, "concurrency");
    mkdirSync(dir);
    const run = createRunner({ maxConcurrent: 2, maxOutputBytes: 1024 });
    const code = [
      "const fs = require('node:fs'); const path = require('node:path');",
      `const dir = ${JSON.stringify(dir)};`,
      "const count = (prefix) => fs.readdirSync(dir).filter((f) => f.startsWith(prefix)).length;",
      "const doneAtStart = count('done-');",
      "fs.writeFileSync(path.join(dir, 'started-' + process.pid), '');",
      "const end = Date.now() + 8000;",
      "const tick = () => {",
      "  const started = count('started-');",
      "  if (started < 2 && Date.now() < end) return setTimeout(tick, 20);",
      "  fs.writeFileSync(path.join(dir, 'done-' + process.pid), '');",
      "  process.stdout.write(JSON.stringify({ doneAtStart, started }));",
      "};",
      "tick();",
    ].join("\n");
    const results = await Promise.all(
      [0, 1, 2].map(() => run({ ...script(code), timeoutMs: 10_000 })),
    );
    const [first, second, third] = results.map(
      (r) => JSON.parse(r.stdout) as { doneAtStart: number; started: number },
    );
    expect(first?.started).toBeGreaterThanOrEqual(2);
    expect(second?.started).toBeGreaterThanOrEqual(2);
    expect(first?.doneAtStart).toBe(0);
    expect(second?.doneAtStart).toBe(0);
    expect(third?.doneAtStart).toBeGreaterThanOrEqual(1);
  }, 15_000);

  test("shutdown kills a live child's group and leaves queued requests unspawned", async () => {
    const pidFile = join(scratch, "shutdown-grandchild.pid");
    const run = createRunner({ maxConcurrent: 1, maxOutputBytes: 1024 });
    const first = run({ ...script(withGrandchild(pidFile)), timeoutMs: 10_000 });
    const queued = run({ ...script("console.log('spawned')"), timeoutMs: 10_000 });
    expect(await waitFor(() => existsSync(pidFile), 5_000)).toBe(true);
    run.shutdown();
    expect((await first).exitCode).toBe(137);
    await expect(queued).rejects.toMatchObject({ code: "ECLOSED" });
    const grandchild = Number(readFileSync(pidFile, "utf8"));
    expect(await waitFor(() => !processExists(grandchild), 3_000)).toBe(true);
  }, 15_000);
});
