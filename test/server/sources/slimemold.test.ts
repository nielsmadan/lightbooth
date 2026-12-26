import { describe, expect, test } from "vitest";
import type { RunResult } from "../../../src/server/run";
import { type Invocation, runInvocation } from "../../../src/server/sources/common";
import {
  health,
  isLogCursor,
  log,
  parseHealth,
  parseLog,
  parseSelfCheck,
  parseStartCheck,
  parseStatus,
  parseTrace,
  parseUsageReport,
  selfcheck,
  startCheck,
  status,
  trace,
} from "../../../src/server/sources/slimemold";
import { usageReportDocument } from "../../usage-report-document";
import { failureOf, fakeRunner, fixture, fixtureText } from "../fixture";

const homeDir = "/opt/example/home";
const ctx = { executable: "slimemold", homeDir };

const exit = (exitCode: number, name: string): RunResult => ({
  exitCode,
  stdout: fixtureText(name),
  stderr: "",
});

function runWith<T extends { warnings: string[] }>(result: RunResult, invocation: Invocation<T>) {
  const { runner, calls } = fakeRunner(() => result);
  return { result: runInvocation(runner, ctx, invocation), calls };
}

const edited = (name: string, edit: (json: Record<string, unknown>) => void): unknown => {
  const json = fixture(name) as Record<string, unknown>;
  edit(json);
  return json;
};

describe("parseHealth", () => {
  test("live health keeps the version, commit and every job field", () => {
    const parsed = parseHealth(fixture("sm-health.json"));
    expect(parsed).toMatchObject({ version: "0.2.0", commit: "text-0004", warnings: [] });
    expect(parsed.generatedAt).toBe(1797077570);
    expect(parsed.jobs.map((j) => j.name)).toEqual(["clock-tick", "clock-nudge"]);
    expect(parsed.jobs[0]).toEqual({
      name: "clock-tick",
      expectedIntervalSecs: 300,
      lastRunAt: 1797077423,
      lastSuccessAt: 1797077423,
      lastError: { at: 1797045598, message: "text-0005" },
      launchdLastExit: 0,
      failedRuns: [{ startedAt: 1797045564, exit: 1 }],
      missedSlots: [],
      unobservedSlots: [],
      healthy: true,
      reason: null,
    });
    expect(parsed.jobs[1]?.launchdLastExit).toBeNull();
  });

  test("a healthy document without a commit keeps its warnings", () => {
    const parsed = parseHealth(fixture("sm-health-warning.json"));
    expect(parsed.commit).toBeNull();
    expect(parsed.warnings).toEqual(["text-0007"]);
  });

  test("unhealthy jobs carry their reason, failed runs and history gaps", () => {
    const [tick, nudge] = parseHealth(fixture("sm-health-unhealthy.json")).jobs;
    expect(tick).toMatchObject({
      healthy: false,
      reason: "text-0009",
      lastSuccessAt: null,
      failedRuns: [{ startedAt: 1796952631, exit: 1 }],
      unobservedSlots: [1796952931, 1796953231],
    });
    expect(nudge).toMatchObject({ healthy: false, reason: "text-0010", lastRunAt: null });
  });

  test("absent optional job fields read as null", () => {
    const json = edited("sm-health.json", (doc) => {
      const [job] = doc.jobs as Record<string, unknown>[];
      for (const key of ["expected_interval_secs", "failed_runs", "unobserved_slots", "reason"]) {
        delete job?.[key];
      }
    });
    expect(parseHealth(json).jobs[0]).toMatchObject({
      expectedIntervalSecs: null,
      failedRuns: null,
      unobservedSlots: null,
      reason: null,
    });
  });

  test("a malformed job is skipped with a warning", () => {
    const json = edited("sm-health.json", (doc) => {
      (doc.jobs as unknown[]).push({ name: "clock-other" });
    });
    const parsed = parseHealth(json);
    expect(parsed.jobs).toHaveLength(2);
    expect(parsed.warnings).toEqual(["1 slimemold records skipped"]);
  });

  test.each([
    [2, "unsupported schema_version 2"],
    [undefined, "unsupported schema_version missing"],
  ])("schema_version %s is refused", (version, message) => {
    const json = edited("sm-health.json", (doc) => {
      doc.schema_version = version;
    });
    expect(() => parseHealth(json)).toThrow(message);
  });
});

describe("parseHealth leftover_sessions", () => {
  test("an older producer without the object reads as absent", () => {
    const parsed = parseHealth(fixture("sm-health.json"));
    expect(parsed.leftoverSessions).toEqual({ state: "absent" });
    expect(parsed.warnings).toEqual([]);
  });

  test("an explicit null reads as unreadable and leaves the jobs intact", () => {
    const json = edited("sm-health.json", (doc) => {
      doc.leftover_sessions = null;
    });
    const parsed = parseHealth(json);
    expect(parsed.leftoverSessions).toEqual({ state: "unreadable" });
    expect(parsed.jobs.length).toBeGreaterThan(0);
    expect(parsed.warnings).toEqual(["leftover_sessions unreadable"]);
  });

  test("the live unavailable inventory keeps its status and issue", () => {
    const parsed = parseHealth(fixture("sm-health-leftovers-unavailable.json"));
    expect(parsed.version).toBe("0.2.0+c6a8de366504");
    expect(parsed.leftoverSessions).toEqual({
      state: "reported",
      status: "unavailable",
      issues: ["launch_records_unavailable"],
      findings: [],
      unreadableFindings: 0,
    });
    expect(parsed.jobs.map((job) => job.healthy)).toEqual([true, true]);
    expect(parsed.warnings).toEqual([]);
  });

  test("findings keep every field and are deduplicated by id, first one kept", () => {
    const parsed = parseHealth(fixture("hand-sm-health-leftovers.json")).leftoverSessions;
    expect(parsed).toMatchObject({ state: "reported", status: "ok", unreadableFindings: 0 });
    expect(parsed.state === "reported" && parsed.findings).toEqual([
      {
        id: "example-id-0001",
        agent: "alpha",
        harness: "pi",
        launchId: "text-0003",
        sessionId: "sess-0001",
        reason: "duplicate",
        processes: [{ pid: 2143, startedAt: 1797102630 }],
      },
      {
        id: "example-id-0002",
        agent: "beta",
        harness: "codex",
        launchId: "text-0004",
        sessionId: null,
        reason: "unbound",
        processes: [
          { pid: 3301, startedAt: 1797099000 },
          { pid: 3302, startedAt: 1797099001 },
        ],
      },
    ]);
  });

  test("a partial inventory keeps its verified findings and unknown issue codes", () => {
    const parsed = parseHealth(fixture("hand-sm-health-leftovers-partial.json")).leftoverSessions;
    expect(parsed).toMatchObject({
      state: "reported",
      status: "partial",
      issues: ["snapshot_changed", "example_future_code"],
      findings: [{ id: "example-id-0003", reason: "ended", agent: "gamma" }],
    });
  });

  test("a malformed finding is skipped and counted", () => {
    const json = edited("hand-sm-health-leftovers.json", (doc) => {
      const leftovers = doc.leftover_sessions as { findings: unknown[] };
      leftovers.findings.push({ id: "example-id-0009" });
    });
    const parsed = parseHealth(json);
    expect(parsed.leftoverSessions).toMatchObject({ unreadableFindings: 1 });
    expect(parsed.warnings).toEqual(["1 slimemold records skipped"]);
  });

  test("a malformed object reads as unreadable and leaves the jobs intact", () => {
    const json = edited("sm-health-leftovers-unavailable.json", (doc) => {
      doc.leftover_sessions = { status: 3, issues: [], findings: [] };
    });
    const parsed = parseHealth(json);
    expect(parsed.leftoverSessions).toEqual({ state: "unreadable" });
    expect(parsed.jobs).toHaveLength(2);
    expect(parsed.warnings).toEqual(["leftover_sessions unreadable"]);
  });
});

describe("parseSelfCheck", () => {
  test("live self-check lists each check in order", () => {
    const parsed = parseSelfCheck(fixture("sm-selfcheck.json"));
    expect(parsed).toMatchObject({ version: "0.2.0", commit: "text-0004", warnings: [] });
    expect(parsed.checks).toEqual([
      { name: "binary_starts", pass: true, message: "text-0006" },
      { name: "config_parses", pass: true, message: "text-0007" },
      { name: "store_opens", pass: true, message: "text-0008" },
      { name: "jobs_loaded", pass: true, message: "text-0009" },
    ]);
  });

  test("failing checks keep their messages; an unknown check name is kept", () => {
    const json = edited("sm-selfcheck-failing.json", (doc) => {
      (doc.checks as unknown[]).push({ name: "example_check", pass: true });
    });
    const parsed = parseSelfCheck(json);
    expect(parsed.checks.filter((c) => !c.pass).map((c) => [c.name, c.message])).toEqual([
      ["config_parses", "text-0013"],
      ["jobs_loaded", "text-0015"],
    ]);
    expect(parsed.checks.at(-1)).toEqual({ name: "example_check", pass: true, message: null });
  });
});

describe("parseStartCheck", () => {
  test.each([
    ["sm-start-check.json", "allowed", "text-0010"],
    ["hand-sm-start-paused.json", "paused", "text-9101"],
    ["hand-sm-start-unavailable.json", "unavailable", "text-9102"],
  ])("%s reads as %s", (name, decision, reason) => {
    expect(parseStartCheck(fixture(name))).toEqual({ decision, reason, warnings: [] });
  });

  test("an unknown decision is kept", () => {
    const json = { schema_version: 1, decision: "example-decision", reason: null };
    expect(parseStartCheck(json).decision).toBe("example-decision");
  });
});

describe("parseStatus", () => {
  test("live status keeps agents, triggers in CLI order and the inventory warning", () => {
    const parsed = parseStatus(fixture("sm-status.json"));
    expect(parsed.warnings).toEqual(["text-0001"]);
    expect(parsed.agents).toEqual([
      {
        agent: "alpha",
        phase: null,
        sessionId: null,
        lastTriggerId: "nudge:alpha__1797054569-c767edd2",
        lastActionAt: 1797054569,
      },
      expect.objectContaining({ agent: "beta" }),
      expect.objectContaining({ agent: "gamma", lastTriggerId: "slot:gamma__20261212-1305" }),
    ]);
    expect(parsed.triggers).toHaveLength(26);
    expect(parsed.triggers[0]).toEqual({
      id: "slot:gamma__20261212-1305",
      at: 1797077138,
      kind: "schedule",
      source: "clock",
      target: "gamma",
      actions: ["event:1403", "event:1404", "event:1405", "event:1406", "event:1402"],
    });
  });

  test("a trigger without kind, source or target and an agent without a trigger read as null", () => {
    const parsed = parseStatus(fixture("sm-status-partial.json"));
    expect(parsed.agents[0]).toMatchObject({ agent: "alpha", lastTriggerId: null });
    expect(parsed.triggers.at(-1)).toEqual({
      id: "example-id-0001",
      at: 10,
      kind: null,
      source: null,
      target: null,
      actions: ["event:10"],
    });
  });

  test("unknown trigger kinds and sources are kept", () => {
    const json = edited("sm-status-partial.json", (doc) => {
      const [first] = doc.triggers as Record<string, unknown>[];
      Object.assign(first ?? {}, { kind: "example-kind", source: "example-source" });
    });
    expect(parseStatus(json).triggers[0]).toMatchObject({
      kind: "example-kind",
      source: "example-source",
    });
  });
});

describe("parseLog", () => {
  test("a live page keeps 200 entries newest first and its cursor", () => {
    const parsed = parseLog(fixture("sm-log-page1.json"));
    expect(parsed.entries).toHaveLength(200);
    expect(parsed.nextBefore).toBe("event:1215");
    expect(parsed.warnings).toEqual([]);
    expect(parsed.entries[0]).toEqual({
      id: "event:1414",
      at: 1797077423,
      runId: "example-run-0001",
      triggerId: null,
      action: "run-finish",
      target: null,
      outcome: "finished",
      outcomeClass: "ok",
      detail: null,
      job: null,
      exit: 0,
      durationMs: 280,
      decision: null,
      sessionId: null,
      bellhopMessageId: null,
      message: null,
      cause: null,
    });
  });

  test("restart and phase entries carry their trigger, session, message and cause", () => {
    const entries = parseLog(fixture("sm-log-page1.json")).entries.filter(
      (e) => e.triggerId !== null,
    );
    expect(entries.map((e) => [e.id, e.sessionId, e.message, e.cause])).toEqual([
      ["event:1402", "sess-0001", null, null],
      ["event:1406", null, null, "text-0002"],
      ["event:1405", null, null, null],
      ["event:1404", null, "cb_example_0001", null],
      ["event:1403", null, "cb_example_0001", null],
    ]);
  });

  test("the last page has no cursor and keeps a pause decision", () => {
    const parsed = parseLog(fixture("sm-log-last.json"));
    expect(parsed.nextBefore).toBeNull();
    expect(parsed.entries[0]).toMatchObject({
      action: "tick",
      outcome: "paused",
      outcomeClass: "skipped",
      decision: "paused",
      detail: "text-0002",
    });
  });

  test("unknown actions, outcomes and classes are kept, and so are warnings", () => {
    const json = edited("sm-log-first.json", (doc) => {
      const [first] = doc.entries as Record<string, unknown>[];
      Object.assign(first ?? {}, {
        action: "example-action",
        outcome: "example-outcome",
        outcome_class: "example-class",
      });
      doc.warnings = ["text-9201"];
    });
    const parsed = parseLog(json);
    expect(parsed.entries[0]).toMatchObject({
      action: "example-action",
      outcome: "example-outcome",
      outcomeClass: "example-class",
    });
    expect(parsed.warnings).toEqual(["text-9201"]);
  });
});

describe("parseTrace", () => {
  test("a slot trace keeps its actions oldest first, its warning and null message links", () => {
    const parsed = parseTrace(fixture("sm-trace-slot.json"));
    expect(parsed.warnings).toEqual(["text-0003"]);
    expect(parsed.trigger).toMatchObject({ id: "slot:gamma__20261212-1305", kind: "schedule" });
    expect(parsed.actions.map((a) => a.id)).toEqual([
      "event:1403",
      "event:1404",
      "event:1405",
      "event:1406",
      "event:1402",
    ]);
    expect(parsed.actions[1]?.bellhopMessageId).toBe("bh_example_0001");
    expect(parsed.links).toEqual({
      bellhopSessionIds: ["sess-0001", "sess-0002"],
      bellhopMessageIds: null,
      callboardMessageIds: ["cb_example_0001"],
    });
  });

  test("a nudge trace has empty link lists", () => {
    const parsed = parseTrace(fixture("sm-trace-nudge.json"));
    expect(parsed.trigger).toMatchObject({ kind: "idle", target: "gamma" });
    expect(parsed.links).toEqual({
      bellhopSessionIds: [],
      bellhopMessageIds: [],
      callboardMessageIds: ["cb_example_0002"],
    });
  });

  test("a restart trace spans two runs and links every id", () => {
    const parsed = parseTrace(fixture("sm-trace-restart.json"));
    expect([...new Set(parsed.actions.map((a) => a.runId))]).toEqual([
      "example-run-0004",
      "example-run-0005",
    ]);
    expect(parsed.links.bellhopMessageIds).toEqual(["bh_example_0001"]);
  });

  test("a partial trace keeps the action's own bellhop id beside null message links", () => {
    const parsed = parseTrace(fixture("sm-trace-partial.json"));
    expect(parsed.warnings).toEqual(["text-0005"]);
    expect(parsed.actions[0]?.bellhopMessageId).toBe("bh_example_0001");
    expect(parsed.links.bellhopMessageIds).toBeNull();
  });
});

describe("isLogCursor", () => {
  test.each(["event:1", "event:1215", "event:9223372036854775807"])("accepts %s", (cursor) => {
    expect(isLogCursor(cursor)).toBe(true);
  });

  test.each([
    "event:0",
    "event:01",
    "event:9223372036854775808",
    "event:99999999999999999999",
    "event:-1",
    "event:1a",
    "event: 1",
    "event:",
    "event:١",
    "Event:1",
    "1215",
    "event:1\n",
  ])("refuses %j", (cursor) => {
    expect(isLogCursor(cursor)).toBe(false);
  });
});

describe("invocations", () => {
  test.each([
    [health, ["health", "--json"], "sm-health.json"],
    [selfcheck, ["selfcheck", "--json"], "sm-selfcheck.json"],
    [startCheck, ["policy", "start-check", "--json"], "sm-start-check.json"],
    [status, ["status", "--json", "--limit", "50"], "sm-status.json"],
    [log(null), ["log", "--json", "--limit", "200"], "sm-log-page1.json"],
    [
      log("event:1215"),
      ["log", "--json", "--limit", "200", "--before=event:1215"],
      "sm-log-page2.json",
    ],
    [
      trace("slot:gamma__20261212-1305"),
      ["trace", "--json", "--", "slot:gamma__20261212-1305"],
      "sm-trace-slot.json",
    ],
  ] as const)("runs %j", async (invocation: Invocation<{ warnings: string[] }>, args, name) => {
    const { result, calls } = runWith(exit(0, name), invocation);
    await result;
    expect(calls.map((c) => [c.executable, ...c.args])).toEqual([["slimemold", ...args]]);
  });

  test.each([
    [health, 1, "sm-health-unhealthy.json"],
    [selfcheck, 1, "sm-selfcheck-failing.json"],
    [startCheck, 75, "hand-sm-start-paused.json"],
    [startCheck, 69, "hand-sm-start-unavailable.json"],
  ] as const)("exit %#: a usable non-zero exit still parses", async (invocation, code, name) => {
    const { result } = runWith(exit(code, name), invocation as Invocation<{ warnings: string[] }>);
    await expect(result).resolves.toBeTruthy();
  });

  test.each([
    [health, "sm-health-unreadable.json", "store_unreadable", "store_unreadable: text-0011"],
    [status, "sm-store-unreadable.json", "store_unreadable", "store_unreadable: text-0016"],
    [log("event:1"), "sm-log-invalid-cursor.json", "invalid_cursor", "invalid_cursor: text-0011"],
    [
      trace("example-id-0001"),
      "sm-trace-not-found.json",
      "trigger_not_found",
      "trigger_not_found: text-0012",
    ],
  ] as const)(
    "exit 2 with %s's error document names its code",
    async (invocation, name, code, message) => {
      const { result } = runWith(exit(2, name), invocation as Invocation<{ warnings: string[] }>);
      const failure = await failureOf(result);
      expect(failure.toSourceError()).toEqual({
        source: "slimemold",
        command: [ctx.executable, ...invocation.args].join(" "),
        message,
        code,
      });
      expect(failure.exitCode).toBe(2);
    },
  );

  test("an exit the command does not use fails with its stderr", async () => {
    const { result } = runWith(
      { exitCode: 2, stdout: "", stderr: "usage: slimemold\nslimemold: error: bad argument\n" },
      startCheck,
    );
    const failure = await failureOf(result);
    expect(failure.toSourceError()).toEqual({
      source: "slimemold",
      command: "slimemold policy start-check --json",
      message: "slimemold: error: bad argument",
    });
    expect(failure.exitCode).toBe(2);
  });

  test("status exiting 1 is a failure even with a document", async () => {
    const { result } = runWith(exit(1, "sm-status.json"), status);
    expect((await failureOf(result)).exitCode).toBe(1);
  });

  test("an error document from a usable exit fails with its code", async () => {
    const { result } = runWith(exit(1, "sm-health-unreadable.json"), health);
    const failure = await failureOf(result);
    expect([failure.code, failure.message]).toEqual([
      "store_unreadable",
      "store_unreadable: text-0011",
    ]);
  });

  test("an unknown schema_version from the CLI fails the command", async () => {
    const json = edited("sm-status.json", (doc) => {
      doc.schema_version = 3;
    });
    const { result } = runWith({ exitCode: 0, stdout: JSON.stringify(json), stderr: "" }, status);
    expect((await failureOf(result)).message).toBe("unsupported schema_version 3");
  });

  test("an error document with an unknown schema_version fails on the version, not its code", async () => {
    const json = edited("sm-trace-not-found.json", (doc) => {
      doc.schema_version = 2;
    });
    const { result } = runWith(
      { exitCode: 2, stdout: JSON.stringify(json), stderr: "" },
      trace("slot:gamma__20261212-1305"),
    );
    const failure = await failureOf(result);
    expect([failure.code, failure.message, failure.exitCode]).toEqual([
      null,
      "unsupported schema_version 2",
      2,
    ]);
  });
});

describe("usage report", () => {
  const [row, ...rows] = usageReportDocument.rows;

  test("ignores fields it does not know", () => {
    const { report } = parseUsageReport({ ...usageReportDocument, later: { example: 1 } });
    expect(report.rows).toHaveLength(usageReportDocument.rows.length);
  });

  test.each([
    ["a negative count", { ...row, input: -1 }],
    ["a missing count", { ...row, output: undefined }],
    ["a day that is not a date", { ...row, day: "yesterday" }],
  ])("%s in one row refuses the whole report", (_name, bad) => {
    expect(() => parseUsageReport({ ...usageReportDocument, rows: [bad, ...rows] })).toThrow(
      "unexpected slimemold output at rows.0",
    );
  });

  test("an unknown status is refused", () => {
    expect(() => parseUsageReport({ ...usageReportDocument, status: "example" })).toThrow(
      "unexpected slimemold output at status",
    );
  });

  test("preserves group (string, null, or absent), cost, and cost_partial", () => {
    const { report } = parseUsageReport({
      ...usageReportDocument,
      rows: [
        { ...row, group: "spore", cost: 12.5, cost_partial: false, extra_field: "ignored" },
        { ...row, group: null, cost: null, cost_partial: true },
        { ...row },
      ],
    });
    expect(report.rows[0]?.group).toBe("spore");
    expect(report.rows[0]?.cost).toBe(12.5);
    expect(report.rows[0]?.costPartial).toBe(false);
    expect(report.rows[1]?.group).toBeNull();
    expect(report.rows[1]?.cost).toBeNull();
    expect(report.rows[1]?.costPartial).toBe(true);
    expect("group" in (report.rows[2] ?? {})).toBe(false);
    expect(report.rows[2]?.cost).toBeNull();
    expect(report.rows[2]?.costPartial).toBe(false);
  });
});
