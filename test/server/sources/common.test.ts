import { describe, expect, test } from "vitest";
import { z } from "zod";
import {
  commandLabel,
  type Invocation,
  type Parsed,
  parseEnvelope,
  parseRecords,
  runInvocation,
  withCliWarnings,
} from "../../../src/server/sources/common";
import { failureOf, fakeRunner, ok } from "../fixture";

const homeDir = "/opt/example/home";
const ctx = { executable: "hooklinesinker", homeDir };

const echo: Invocation<Parsed<unknown>> = {
  source: "hooklinesinker",
  args: ["sessions", "--json"],
  parse: (json) => ({ records: [json], warnings: [`seen in ${homeDir}/x`] }),
};

describe("commandLabel", () => {
  test("joins the executable and args with the home replaced", () => {
    expect(commandLabel({ executable: `${homeDir}/bin/rl`, homeDir }, ["usage", "--json"])).toBe(
      "~/bin/rl usage --json",
    );
  });
});

describe("parseRecords", () => {
  test("keeps valid records and counts skipped ones", () => {
    const parsed = parseRecords("callboard", z.object({ id: z.string() }), [{ id: "a" }, {}]);
    expect(parsed).toEqual({ records: [{ id: "a" }], warnings: ["1 callboard records skipped"] });
  });
});

describe("withCliWarnings", () => {
  test("puts the CLI's warnings first", () => {
    expect(withCliWarnings({ records: [1], warnings: ["2 records skipped"] }, ["cli"])).toEqual({
      records: [1],
      warnings: ["cli", "2 records skipped"],
    });
  });
});

describe("parseEnvelope", () => {
  const schema = z.object({ version: z.literal(1), items: z.array(z.unknown()) });

  test("an error payload rejects with its message", () => {
    const payload = { status: "error", error: { code: "x", message: "store busy" } };
    expect(() => parseEnvelope("ringleader", schema, payload, "version")).toThrow("store busy");
  });

  test("a missing version is unsupported", () => {
    expect(() => parseEnvelope("ringleader", schema, { items: [] }, "version")).toThrow(
      "unsupported ringleader version: missing",
    );
  });

  test("a shape mismatch names the path", () => {
    expect(() => parseEnvelope("ringleader", schema, { version: 1, items: 3 }, "version")).toThrow(
      /^unexpected ringleader output at items: /,
    );
  });
});

describe("runInvocation", () => {
  test("passes executable, args and env to the runner and scrubs warnings", async () => {
    const { runner, calls } = fakeRunner(() => ok("{}"));
    const parsed = await runInvocation(runner, ctx, { ...echo, env: { EXAMPLE: undefined } });
    expect(calls.map((c) => [c.executable, c.args, c.env])).toEqual([
      ["hooklinesinker", ["sessions", "--json"], { EXAMPLE: undefined }],
    ]);
    expect(parsed).toEqual({ records: [{}], warnings: ["seen in ~/x"] });
  });

  test("a missing command fails with the not-found message", async () => {
    const { runner } = fakeRunner(() =>
      Object.assign(new Error("spawn hooklinesinker ENOENT"), { code: "ENOENT" }),
    );
    const failure = await failureOf(runInvocation(runner, ctx, echo));
    expect(failure.message).toMatch(/^command not found: hooklinesinker;/);
  });

  test("exit 0 with output that is not JSON fails", async () => {
    const { runner } = fakeRunner(() => ok("hello"));
    const failure = await failureOf(runInvocation(runner, ctx, echo));
    expect(failure.message).toBe("output is not valid JSON");
  });

  test("an allowed exit with non-JSON stdout reports the last stderr line", async () => {
    const { runner } = fakeRunner(() => ({
      exitCode: 1,
      stdout: "",
      stderr: "Traceback\nboom happened\n",
    }));
    const failure = await failureOf(runInvocation(runner, ctx, { ...echo, okExitCodes: [0, 1] }));
    expect(failure.message).toBe("boom happened");
  });

  test("a parse error fails with its message, home replaced", async () => {
    const { runner } = fakeRunner(() => ok("{}"));
    const failing: Invocation<Parsed<unknown>> = {
      ...echo,
      parse: () => {
        throw new Error(`bad record in ${homeDir}/state`);
      },
    };
    const failure = await failureOf(runInvocation(runner, ctx, failing));
    expect(failure.toSourceError()).toEqual({
      source: "hooklinesinker",
      command: "hooklinesinker sessions --json",
      message: "bad record in ~/state",
    });
  });
});

test("an invocation can give a command more time to return partial results", async () => {
  const { runner, calls } = fakeRunner(() => ok("{}"));
  await runInvocation(runner, ctx, { ...echo, timeoutMs: 35_000 });
  expect(calls[0]?.timeoutMs).toBe(35_000);
});
