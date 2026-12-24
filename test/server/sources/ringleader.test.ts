import { describe, expect, test } from "vitest";
import type { UsageHome } from "../../../src/server/harness";
import { runInvocation } from "../../../src/server/sources/common";
import { limits, parseLimits, parseUsage, usageRuns } from "../../../src/server/sources/ringleader";
import { limitsDocument } from "../../limits-document";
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

describe("parseLimits", () => {
  const [claude, codex] = limitsDocument.results;
  if (!claude?.data || !codex) throw new Error("missing example results");

  test("keeps the label and windows and drops every other account field", () => {
    expect(parseLimits(limitsDocument)).toEqual({
      records: [
        {
          label: "Claude Code",
          provider: "claude",
          status: "ok",
          stale: false,
          fetchedAt: "2026-12-10T22:25:00+00:00",
          windows: [
            {
              key: "five_hour",
              label: "5-hour",
              usedPercent: 42.5,
              durationMinutes: 300,
              resetsAt: "2026-12-11T01:00:00+00:00",
            },
          ],
        },
        {
          label: "Codex",
          provider: "codex",
          status: "not_configured",
          stale: false,
          fetchedAt: null,
          windows: [],
        },
      ],
      warnings: [],
    });
  });

  test("a bad window or result is skipped with a warning", () => {
    const windows = [...claude.data.windows, { key: "broken" }];
    const parsed = parseLimits({
      ...limitsDocument,
      results: [{ ...claude, data: { windows } }, { provider: "droid" }],
    });
    expect(parsed.records.map((account) => account.windows.length)).toEqual([1]);
    expect(parsed.warnings).toEqual([
      "1 ringleader records skipped",
      "1 ringleader records skipped",
    ]);
  });

  test("an unsupported version rejects", () => {
    expect(() => parseLimits({ ...limitsDocument, version: 2 })).toThrow(
      "unsupported ringleader version: 2",
    );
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

  test("limits runs once with the stripped environment", async () => {
    const { runner, calls } = fakeRunner(() => ok(JSON.stringify(limitsDocument)));
    const parsed = await runInvocation(runner, ctx, limits);
    expect(calls.map((c) => [c.args, c.env])).toStrictEqual([
      [["usage", "limits", "--json"], stripped],
    ]);
    expect(parsed.records).toHaveLength(2);
  });
});
