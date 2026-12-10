import { describe, expect, test } from "vitest";
import { commandErrorMessage, replaceHome, spawnErrorMessage } from "../../src/server/errors";

const homeDir = "/opt/example/home";

describe("commandErrorMessage", () => {
  test("a JSON error payload's message wins over stderr", () => {
    const stdout = JSON.stringify({ status: "error", error: { code: "x", message: "store busy" } });
    expect(commandErrorMessage({ exitCode: 3, stdout, stderr: "noise\n", homeDir })).toBe(
      "store busy",
    );
  });

  test("otherwise the last non-empty stderr line", () => {
    const stderr = "first\nTraceback\n  real failure here  \n\n";
    expect(commandErrorMessage({ exitCode: 1, stdout: "not json", stderr, homeDir })).toBe(
      "real failure here",
    );
  });

  test("the stderr line is truncated to 200 characters", () => {
    const stderr = `${"x".repeat(250)}\n`;
    expect(commandErrorMessage({ exitCode: 1, stdout: "", stderr, homeDir })).toBe("x".repeat(200));
  });

  test("the home directory is replaced by ~", () => {
    const stderr = `cannot open ${homeDir}/state/db\n`;
    expect(commandErrorMessage({ exitCode: 1, stdout: "", stderr, homeDir })).toBe(
      "cannot open ~/state/db",
    );
  });

  test("with no stderr it names the exit code", () => {
    expect(commandErrorMessage({ exitCode: 4, stdout: "", stderr: "", homeDir })).toBe(
      "exited with code 4",
    );
  });
});

describe("spawnErrorMessage", () => {
  test("ENOENT names the command and how to fix it", () => {
    const error = Object.assign(new Error("spawn bellhop ENOENT"), { code: "ENOENT" });
    expect(spawnErrorMessage(error, "bellhop", homeDir)).toBe(
      "command not found: bellhop; set [commands] in the config or PATH in the LaunchAgent",
    );
  });

  test("other errors keep their message with home replaced", () => {
    expect(spawnErrorMessage(new Error(`timed out in ${homeDir}`), "rl", homeDir)).toBe(
      "timed out in ~",
    );
  });
});

describe("replaceHome", () => {
  test("replaces the home directory only at a path boundary", () => {
    expect(replaceHome(`${homeDir}/x and ${homeDir}y/z and ${homeDir}`, homeDir)).toBe(
      `~/x and ${homeDir}y/z and ~`,
    );
  });
});
