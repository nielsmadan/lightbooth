import { describe, expect, test } from "vitest";
import { parseLog } from "../../src/server/sources/slimemold";
import type { ClockLogEntry } from "../../src/shared/api";
import { groupRuns, pauseHolds } from "../../src/shared/clock";
import { fixture } from "../server/fixture";

function entry(
  id: number,
  at: number,
  runId: string,
  action: string,
  extra: Partial<ClockLogEntry> = {},
): ClockLogEntry {
  return {
    id: `event:${id}`,
    at,
    runId,
    triggerId: null,
    action,
    target: null,
    outcome: action === "run-start" ? "started" : "finished",
    outcomeClass: action === "run-start" ? "pending" : "ok",
    detail: null,
    job: null,
    exit: null,
    durationMs: null,
    decision: null,
    sessionId: null,
    bellhopMessageId: null,
    message: null,
    cause: null,
    ...extra,
  };
}

const start = (id: number, at: number, runId: string, job = "clock-tick") =>
  entry(id, at, runId, "run-start", { job });

const finish = (id: number, at: number, runId: string, exit = 0, durationMs = 250) =>
  entry(id, at, runId, "run-finish", {
    exit,
    durationMs,
    outcome: exit === 0 ? "finished" : "failed",
    outcomeClass: exit === 0 ? "ok" : "error",
  });

const hold = (id: number, at: number, action: string, decision: string) =>
  entry(id, at, `example-run-${id}`, action, {
    outcome: "paused",
    outcomeClass: "skipped",
    decision,
    detail: "text-9301",
  });

describe("groupRuns", () => {
  test("joins a start and a finish into one run", () => {
    expect(
      groupRuns([
        finish(3, 101, "run-a", 1, 1250),
        entry(2, 100, "run-a", "tick"),
        start(1, 100, "run-a"),
      ]),
    ).toEqual([
      {
        runId: "run-a",
        job: "clock-tick",
        startedAt: 100,
        finishedAt: 101,
        exit: 1,
        durationMs: 1250,
        outcomeClass: "error",
      },
    ]);
  });

  test("a start without a finish has no finish observed", () => {
    expect(groupRuns([start(1, 100, "run-a", "clock-nudge")])).toEqual([
      {
        runId: "run-a",
        job: "clock-nudge",
        startedAt: 100,
        finishedAt: null,
        exit: null,
        durationMs: null,
        outcomeClass: null,
      },
    ]);
  });

  test("a finish without a start has an unknown job and start", () => {
    expect(groupRuns([finish(9, 200, "run-b")])).toEqual([
      {
        runId: "run-b",
        job: null,
        startedAt: null,
        finishedAt: 200,
        exit: 0,
        durationMs: 250,
        outcomeClass: "ok",
      },
    ]);
  });

  test("a run split across two loaded pages is joined", () => {
    const newer = [finish(20, 300, "run-c"), start(19, 290, "run-d")];
    const older = [entry(12, 120, "run-c", "nudge"), start(11, 110, "run-c", "clock-nudge")];
    expect(
      groupRuns([...newer, ...older]).map((r) => [r.runId, r.job, r.startedAt, r.finishedAt]),
    ).toEqual([
      ["run-d", "clock-tick", 290, null],
      ["run-c", "clock-nudge", 110, 300],
    ]);
  });

  test("a run is joined even when its finish is stamped before its start", () => {
    const [run] = groupRuns([start(5, 500, "run-e"), finish(6, 499, "run-e")]);
    expect([run?.startedAt, run?.finishedAt]).toEqual([500, 499]);
  });

  test("runs starting in the same second are ordered by event id, newest first", () => {
    const runs = groupRuns([
      start(1409, 1797077423, "run-tick", "clock-tick"),
      finish(1411, 1797077423, "run-tick"),
      start(1412, 1797077423, "run-nudge", "clock-nudge"),
      finish(1414, 1797077423, "run-nudge"),
    ]);
    expect(runs.map((r) => r.runId)).toEqual(["run-nudge", "run-tick"]);
  });

  test("an entry loaded twice yields one run", () => {
    const page = [finish(2, 101, "run-a"), start(1, 100, "run-a")];
    expect(groupRuns([...page, ...page])).toHaveLength(1);
  });

  test("pause holds contribute no runs", () => {
    const entries = [hold(4, 400, "tick", "paused"), hold(3, 300, "nudge", "unavailable")];
    expect(groupRuns(entries)).toEqual([]);
  });

  test("the live pages group into runs with each job's start", () => {
    const entries = ["sm-log-page1.json", "sm-log-page2.json"].flatMap(
      (name) => parseLog(fixture(name)).entries,
    );
    const runs = groupRuns(entries);
    expect(runs[0]).toMatchObject({ job: "clock-nudge", startedAt: 1797077423, exit: 0 });
    expect(runs.at(-1)).toMatchObject({ job: null, finishedAt: 1797057876, durationMs: 236 });
    expect(new Set(runs.map((r) => r.job))).toEqual(new Set(["clock-tick", "clock-nudge", null]));
  });
});

describe("pauseHolds", () => {
  test("lists paused and unavailable ticks and nudges newest first", () => {
    const entries = [
      hold(3, 300, "nudge", "unavailable"),
      start(5, 500, "run-a"),
      hold(4, 400, "tick", "paused"),
      hold(4, 400, "tick", "paused"),
    ];
    expect(pauseHolds(entries)).toEqual([
      {
        id: "event:4",
        at: 400,
        runId: "example-run-4",
        action: "tick",
        decision: "paused",
        detail: "text-9301",
      },
      {
        id: "event:3",
        at: 300,
        runId: "example-run-3",
        action: "nudge",
        decision: "unavailable",
        detail: "text-9301",
      },
    ]);
  });

  test("a paused restart or an allowed tick is no hold", () => {
    const entries = [hold(1, 100, "restart", "paused"), hold(2, 200, "tick", "allowed")];
    expect(pauseHolds([...entries, hold(3, 300, "tick", "paused")]).map((h) => h.id)).toEqual([
      "event:3",
    ]);
  });

  test("the hold in the last fixture page is found", () => {
    expect(pauseHolds(parseLog(fixture("sm-log-last.json")).entries)).toEqual([
      {
        id: "event:4",
        at: 1797000005,
        runId: "example-run-0002",
        action: "tick",
        decision: "paused",
        detail: "text-0002",
      },
    ]);
  });
});
