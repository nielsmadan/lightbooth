import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, test } from "vitest";
import { superviseChild } from "../../src/server/child";
import { exitingWithGrandchild, processExists, script, waitFor, withGrandchild } from "./processes";

const scratch = mkdtempSync(join(tmpdir(), "lightbooth-child-"));
afterAll(() => rmSync(scratch, { recursive: true, force: true }));

const limits = { remainingMs: 10_000, maxOutputBytes: 1024 };

describe("superviseChild", () => {
  test("resolves a non-zero exit with its code and output", async () => {
    const child = superviseChild(
      {
        ...script("process.stdout.write('out'); process.stderr.write('bad\\n'); process.exit(3)"),
        timeoutMs: 10_000,
      },
      limits,
    );
    expect(await child.result).toEqual({ exitCode: 3, stdout: "out", stderr: "bad\n" });
  });

  test("passes the exact input through the pipe and closes it", async () => {
    const stdin = "-Grüße\nZweite Zeile\n";
    const child = superviseChild(
      {
        ...script("process.stdin.pipe(process.stdout)"),
        stdin,
        timeoutMs: 10_000,
      },
      limits,
    );
    expect(await child.result).toEqual({ exitCode: 0, stdout: stdin, stderr: "" });
  });

  test("survives a child exiting without reading its input", async () => {
    const child = superviseChild(
      {
        ...script("process.exit(2)"),
        stdin: "x".repeat(1024 * 1024),
        timeoutMs: 10_000,
      },
      limits,
    );
    expect((await child.result).exitCode).toBe(2);
  });

  test("merges env and removes keys mapped to undefined", async () => {
    process.env.LIGHTBOOTH_TEST_REMOVED = "present";
    try {
      const child = superviseChild(
        {
          ...script(
            "process.stdout.write(JSON.stringify([process.env.LIGHTBOOTH_TEST_ADDED, process.env.LIGHTBOOTH_TEST_REMOVED ?? 'gone']))",
          ),
          env: { LIGHTBOOTH_TEST_ADDED: "added", LIGHTBOOTH_TEST_REMOVED: undefined },
          timeoutMs: 10_000,
        },
        limits,
      );
      expect(JSON.parse((await child.result).stdout)).toEqual(["added", "gone"]);
    } finally {
      delete process.env.LIGHTBOOTH_TEST_REMOVED;
    }
  });

  test("the remaining time kills the whole group and the error names the requested timeout", async () => {
    const pidFile = join(scratch, "grandchild.pid");
    const child = superviseChild(
      { ...script(withGrandchild(pidFile)), timeoutMs: 9_000 },
      { remainingMs: 4_000, maxOutputBytes: 1024 },
    );
    expect(await waitFor(() => existsSync(pidFile), 4_000)).toBe(true);
    await expect(child.result).rejects.toMatchObject({
      code: "ETIMEDOUT",
      message: "timed out after 9000 ms",
    });
    const grandchild = Number(readFileSync(pidFile, "utf8"));
    expect(grandchild).toBeGreaterThan(0);
    expect(await waitFor(() => !processExists(grandchild), 15_000)).toBe(true);
  }, 60_000);

  test("output over the limit rejects", async () => {
    const child = superviseChild(
      { ...script("process.stdout.write('x'.repeat(10000))"), timeoutMs: 10_000 },
      limits,
    );
    await expect(child.result).rejects.toMatchObject({
      code: "EMAXBUFFER",
      message: "stdout exceeded 1024 bytes",
    });
  });

  test("a missing command rejects with ENOENT", async () => {
    const child = superviseChild(
      { executable: join(scratch, "no-such-command"), args: [], timeoutMs: 10_000 },
      limits,
    );
    await expect(child.result).rejects.toMatchObject({ code: "ENOENT" });
  });

  test("kill ends a running child's whole group with SIGKILL", async () => {
    const pidFile = join(scratch, "killed-grandchild.pid");
    const child = superviseChild({ ...script(withGrandchild(pidFile)), timeoutMs: 10_000 }, limits);
    expect(await waitFor(() => existsSync(pidFile), 5_000)).toBe(true);
    child.kill();
    expect((await child.result).exitCode).toBe(137);
    const grandchild = Number(readFileSync(pidFile, "utf8"));
    expect(await waitFor(() => !processExists(grandchild), 15_000)).toBe(true);
  }, 60_000);

  test("kill ends a grandchild that holds the pipes after the child itself exited", async () => {
    const pidFile = join(scratch, "orphan-grandchild.pid");
    const child = superviseChild(
      { ...script(exitingWithGrandchild(pidFile)), timeoutMs: 60_000 },
      { remainingMs: 60_000, maxOutputBytes: 1024 },
    );
    expect(await waitFor(() => existsSync(pidFile), 15_000)).toBe(true);
    const [leader, grandchild] = readFileSync(pidFile, "utf8").split(" ").map(Number);
    expect(await waitFor(() => !processExists(leader ?? 0), 15_000)).toBe(true);
    child.kill();
    expect(await waitFor(() => !processExists(grandchild ?? 0), 15_000)).toBe(true);
    expect((await child.result).exitCode).toBe(0);
  }, 60_000);
});
