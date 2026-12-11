import { describe, expect, test } from "vitest";
import type { UsageHome } from "../../../src/server/harness";
import { runInvocation } from "../../../src/server/sources/common";
import {
  parseUsage,
  parseWindows,
  usageRuns,
  windows,
} from "../../../src/server/sources/ringleader";
import { failureOf, fakeRunner, fixture, fixtureText, ok } from "../fixture";

const homeDir = "/opt/example/home";
const ctx = { executable: "rl", homeDir };

describe("parseUsage", () => {
  test("usage fixture keeps per-day totals and rows, cost absent as null", () => {
    const { usage, warnings } = parseUsage(fixture("rl-usage.json"));
    expect(warnings).toEqual([]);
    expect(usage.since).toBe("2026-12-04");
    expect(usage.costPartial).toBe(true);
    expect(usage.totalTokens).toBe(639257975);
    expect(Object.keys(usage.perDay)).toHaveLength(7);
    expect(usage.rows.find((r) => r.key === "codex")).toEqual({
      key: "codex",
      tokens: 4085877,
      cost: null,
      costPartial: false,
    });
    expect(usage.rows.find((r) => r.key === "claude")?.cost).toBe(281.98);
  });

  test("an unsupported usage version rejects", () => {
    expect(() =>
      parseUsage({
        version: 2,
        kind: "usage_local",
        since: null,
        total_tokens: 0,
        total_cost: null,
        per_day: {},
        rows: [],
      }),
    ).toThrow("unsupported ringleader version: 2");
  });
});

describe("parseWindows", () => {
  test("a harness that is not an object is skipped with a warning, others kept", () => {
    const parsed = parseWindows({
      claude: null,
      codex: {
        weekly: {
          used_percent: 1,
          window_minutes: 10080,
          resets_at: "2026-12-10T00:00:00Z",
          plan_type: null,
          as_of: "2026-12-10T00:00:00Z",
        },
      },
    });
    expect(parsed.records.map((w) => w.harness)).toEqual(["codex"]);
    expect(parsed.warnings).toEqual(["1 ringleader harnesses skipped"]);
  });

  test("windows fixture yields one window per harness, skipping expired keys", () => {
    const parsed = parseWindows(fixture("rl-windows.json"));
    expect(parsed.records.map((w) => `${w.harness}/${w.window}`).sort()).toEqual([
      "claude/weekly",
      "codex/weekly",
    ]);
    expect(parsed.records.find((w) => w.harness === "codex")).toEqual({
      harness: "codex",
      window: "weekly",
      usedPercent: 46,
      windowMinutes: 10080,
      resetsAt: "2026-12-12T12:30:17+00:00",
      asOf: "2026-12-10T22:21:29.424Z",
      planType: "pro",
    });
  });
});

describe("invocations", () => {
  const homes: UsageHome[] = [
    { harness: "codex", dir: "/opt/example/codex-home" },
    { harness: "pi", dir: "/opt/example/pi/agent" },
  ];
  const stripped = {
    CLAUDE_CONFIG_DIR: undefined,
    CODEX_HOME: undefined,
    PI_CODING_AGENT_DIR: undefined,
    SESSION_TRACKER_PROJECTS_DIR: undefined,
    CODEX_SESSIONS_DIR: undefined,
    PI_SESSIONS_DIR: undefined,
  };
  const runAll = (runner: Parameters<typeof runInvocation>[0], list: UsageHome[]) =>
    Promise.all(usageRuns("2026-12-04", list).map((inv) => runInvocation(runner, ctx, inv)));

  test("one default run plus one per home, each with the strip list and its override", async () => {
    const { runner, calls } = fakeRunner(() => ok(fixtureText("rl-usage.json")));
    const runs = await runAll(runner, homes);

    expect(calls.map((c) => c.args)).toEqual([
      ["usage", "--since", "2026-12-04", "--by", "source", "--json"],
      ["usage", "--since", "2026-12-04", "--source", "codex", "--by", "source", "--json"],
      ["usage", "--since", "2026-12-04", "--source", "pi", "--by", "source", "--json"],
    ]);
    expect(calls.map((c) => c.env)).toStrictEqual([
      stripped,
      { ...stripped, CODEX_HOME: "/opt/example/codex-home" },
      { ...stripped, PI_CODING_AGENT_DIR: "/opt/example/pi/agent" },
    ]);
    expect(runs.map((r) => r.home)).toEqual([null, ...homes]);
    expect(runs[0]?.usage.totalTokens).toBe(639257975);
  });

  test("a claude home overrides CLAUDE_CONFIG_DIR", async () => {
    const { runner, calls } = fakeRunner(() => ok(fixtureText("rl-usage.json")));
    await runAll(runner, [{ harness: "claude", dir: "/opt/example/claude-home" }]);
    expect(calls[1]?.env).toStrictEqual({
      ...stripped,
      CLAUDE_CONFIG_DIR: "/opt/example/claude-home",
    });
  });

  test("any failing run fails the whole set", async () => {
    const { runner } = fakeRunner((req) =>
      req.args.includes("--source")
        ? { exitCode: 2, stdout: "", stderr: "no such home\n" }
        : ok(fixtureText("rl-usage.json")),
    );
    const failure = await failureOf(runAll(runner, homes));
    expect(failure.message).toBe("no such home");
    expect(failure.source).toBe("ringleader");
  });

  test("windows runs once with the stripped environment", async () => {
    const { runner, calls } = fakeRunner(() => ok(fixtureText("rl-windows.json")));
    const parsed = await runInvocation(runner, ctx, windows);
    expect(calls.map((c) => [c.args, c.env])).toStrictEqual([
      [["usage", "windows", "--json"], stripped],
    ]);
    expect(parsed.records).toHaveLength(2);
  });
});
