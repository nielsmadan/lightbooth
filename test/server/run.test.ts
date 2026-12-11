import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, test } from "vitest";
import { parseConfig } from "../../src/server/config";
import { createSourceRunners, MAX_OUTPUT_BYTES, sourceSlots } from "../../src/server/run";
import { usageRuns } from "../../src/server/sources/ringleader";
import { processExists, script, waitFor, withGrandchild } from "./processes";

const scratch = mkdtempSync(join(tmpdir(), "lightbooth-run-"));
afterAll(() => rmSync(scratch, { recursive: true, force: true }));

function createRunner(slots: number) {
  const { runners, shutdown } = createSourceRunners({ only: slots });
  return Object.assign(runners.only, { shutdown });
}

describe("a source runner", () => {
  test("runs a command and resolves with its result", async () => {
    const run = createRunner(4);
    const result = await run({ ...script("process.stdout.write('out')"), timeoutMs: 10_000 });
    expect(result).toEqual({ exitCode: 0, stdout: "out", stderr: "" });
  });

  test("time spent queued for a slot counts against the timeout", async () => {
    const run = createRunner(1);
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
    const run = createRunner(1);
    const first = run({ ...script("setTimeout(() => {}, 700)"), timeoutMs: 10_000 });
    await expect(run({ ...script("console.log('x')"), timeoutMs: 200 })).rejects.toThrow(
      /waiting for a runner slot/,
    );
    await first;
    const third = await run({ ...script("process.stdout.write('third')"), timeoutMs: 5_000 });
    expect(third.stdout).toBe("third");
  }, 15_000);

  test("a command that queued runs only for the time left of its original deadline", async () => {
    const run = createRunner(1);
    const first = run({ ...script("setTimeout(() => {}, 1000)"), timeoutMs: 10_000 });
    const started = Date.now();
    const queued = run({ ...script("setInterval(() => {}, 1000)"), timeoutMs: 1_500 });
    await first;
    await expect(queued).rejects.toThrow(/timed out after 1500 ms$/);
    expect(Date.now() - started).toBeLessThan(2_400);
  }, 15_000);

  test.each([
    {
      name: "a timeout",
      request: { ...script("setInterval(() => {}, 1000)"), timeoutMs: 300 },
      code: "ETIMEDOUT",
    },
    {
      name: "an output overflow",
      request: {
        ...script(`process.stdout.write('x'.repeat(${MAX_OUTPUT_BYTES + 1}))`),
        timeoutMs: 10_000,
      },
      code: "EMAXBUFFER",
    },
    {
      name: "a missing command",
      request: { executable: join(scratch, "no-such-command"), args: [], timeoutMs: 10_000 },
      code: "ENOENT",
    },
  ])("$name rejects with $code and frees its slot", async ({ request, code }) => {
    const run = createRunner(1);
    await expect(run(request)).rejects.toMatchObject({ code });
    const next = await run({ ...script("process.stdout.write('next')"), timeoutMs: 2_000 });
    expect(next.stdout).toBe("next");
  });

  test("with 2 slots a third command starts only after one finishes", async () => {
    const dir = join(scratch, "concurrency");
    mkdirSync(dir);
    const run = createRunner(2);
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
    const run = createRunner(1);
    const first = run({ ...script(withGrandchild(pidFile)), timeoutMs: 10_000 });
    const queued = run({ ...script("console.log('spawned')"), timeoutMs: 10_000 }).catch(
      (error: unknown) => error,
    );
    expect(await waitFor(() => existsSync(pidFile), 5_000)).toBe(true);
    run.shutdown();
    expect((await first).exitCode).toBe(137);
    expect(await queued).toMatchObject({ code: "ECLOSED" });
    const grandchild = Number(readFileSync(pidFile, "utf8"));
    expect(await waitFor(() => !processExists(grandchild), 3_000)).toBe(true);
  }, 15_000);

  test("a request after shutdown is refused", async () => {
    const run = createRunner(1);
    run.shutdown();
    await expect(
      run({ ...script("console.log('spawned')"), timeoutMs: 10_000 }),
    ).rejects.toMatchObject({ code: "ECLOSED", message: "runner is shutting down" });
  });
});

describe("createSourceRunners", () => {
  test("a source with every slot hung does not delay another source", async () => {
    const { runners, shutdown } = createSourceRunners({ alpha: 1, beta: 1 });
    const hung = runners.alpha({ ...script("setInterval(() => {}, 1000)"), timeoutMs: 10_000 });
    const other = await runners.beta({
      ...script("process.stdout.write('beta')"),
      timeoutMs: 2_000,
    });
    expect(other.stdout).toBe("beta");
    shutdown();
    expect((await hung).exitCode).toBe(137);
  }, 15_000);

  test("requests to the same source queue for that source's slots", async () => {
    const { runners, shutdown } = createSourceRunners({ alpha: 1, beta: 1 });
    const hung = runners.alpha({ ...script("setInterval(() => {}, 1000)"), timeoutMs: 10_000 });
    await expect(runners.alpha({ ...script("console.log('x')"), timeoutMs: 200 })).rejects.toThrow(
      /waiting for a runner slot/,
    );
    shutdown();
    expect((await hung).exitCode).toBe(137);
  }, 15_000);

  test("each source gets its own slot count", async () => {
    const { runners, shutdown } = createSourceRunners({ alpha: 3, beta: 1 });
    const hang = () =>
      runners.alpha({ ...script("setInterval(() => {}, 1000)"), timeoutMs: 10_000 });
    const hung = [hang(), hang()];
    const third = await runners.alpha({
      ...script("process.stdout.write('third')"),
      timeoutMs: 2_000,
    });
    expect(third.stdout).toBe("third");
    shutdown();
    expect((await Promise.all(hung)).map((r) => r.exitCode)).toEqual([137, 137]);
  }, 15_000);

  test("one shutdown kills live children of every source and refuses queued ones", async () => {
    const { runners, shutdown } = createSourceRunners({ alpha: 1, beta: 1 });
    const pidFile = join(scratch, "sources-started.pid");
    const alpha = runners.alpha({ ...script(withGrandchild(pidFile)), timeoutMs: 10_000 });
    const beta = runners.beta({ ...script("setInterval(() => {}, 1000)"), timeoutMs: 10_000 });
    const queued = runners
      .beta({ ...script("console.log('spawned')"), timeoutMs: 10_000 })
      .catch((error: unknown) => error);
    expect(await waitFor(() => existsSync(pidFile), 5_000)).toBe(true);
    shutdown();
    expect([(await alpha).exitCode, (await beta).exitCode]).toEqual([137, 137]);
    expect(await queued).toMatchObject({ code: "ECLOSED" });
  }, 15_000);
});

describe("sourceSlots", () => {
  const homeDir = "/opt/example/home";
  const configWith = (homes: string) =>
    parseConfig(
      `allowed_logins = ["you@example.com"]\n[recent]\ngroup = "crew"\n${homes}`,
      homeDir,
    );

  test.each([
    { name: "no extra homes", homes: "" },
    {
      name: "two extra homes",
      homes:
        '[[usage.homes]]\nharness = "codex"\ndir = "/opt/example/a"\n[[usage.homes]]\nharness = "pi"\ndir = "/opt/example/b"\n',
    },
  ])("ringleader can run every rl command of one usage request at once with $name", ({ homes }) => {
    const config = configWith(homes);
    const perRequest = usageRuns("2026-12-04", config.usage.homes).length + 1;
    expect(sourceSlots(config).ringleader).toBe(perRequest);
  });
});
