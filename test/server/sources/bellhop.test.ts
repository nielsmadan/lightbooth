import { describe, expect, test } from "vitest";
import {
  agents,
  parseBellhopAgents,
  parseBellhopSessions,
  sessions,
} from "../../../src/server/sources/bellhop";
import { runInvocation } from "../../../src/server/sources/common";
import { failureOf, fakeRunner, fixture, fixtureText, ok } from "../fixture";

const homeDir = "/opt/example/home";

describe("parseBellhopAgents", () => {
  test("agents fixture parses every agent with its binding", () => {
    const parsed = parseBellhopAgents(fixture("bellhop-agents.json"));
    expect(parsed.warnings).toEqual([]);
    expect(parsed.records.map((a) => a.agent)).toEqual(["alpha", "beta", "gamma"]);
    expect(parsed.records[0]).toEqual({
      agent: "alpha",
      harness: "codex",
      configured: true,
      binding: { state: "live", sessionId: "sess-0001", cause: "text-0001", detail: null },
    });
  });

  test("hand-written agents: null binding and harness, a skipped record, CLI warnings", () => {
    const parsed = parseBellhopAgents(fixture("hand-bellhop-agents.json"));
    expect(parsed.records[0]).toEqual({
      agent: "delta",
      harness: null,
      configured: false,
      binding: null,
    });
    expect(parsed.records).toHaveLength(2);
    expect(parsed.warnings).toEqual(["text-9001", "1 bellhop records skipped"]);
  });

  test("hand-written error payload rejects with its message", () => {
    expect(() => parseBellhopAgents(fixture("hand-bellhop-error.json"))).toThrow("text-9004");
  });

  test("an unsupported schema_version rejects", () => {
    expect(() => parseBellhopAgents({ schema_version: 2, warnings: [], agents: [] })).toThrow(
      "unsupported bellhop schema_version: 2",
    );
  });
});

describe("parseBellhopSessions", () => {
  test("sessions fixture parses reachability and pending", () => {
    const parsed = parseBellhopSessions(fixture("bellhop-sessions.json"));
    expect(parsed.records).toHaveLength(8);
    expect(parsed.records.find((s) => s.sessionId === "sess-0003")).toEqual({
      sessionId: "sess-0003",
      harness: "pi",
      title: null,
      phase: "working",
      observedAt: "2026-12-10T22:28:07Z",
      agent: "gamma",
      reachable: true,
      pending: 0,
    });
  });
});

describe("invocations", () => {
  test("agents runs the exact command and parses its output", async () => {
    const { runner, calls } = fakeRunner(() => ok(fixtureText("bellhop-agents.json")));
    const parsed = await runInvocation(runner, { executable: "bellhop", homeDir }, agents);
    expect(calls.map((c) => [c.executable, ...c.args])).toEqual([["bellhop", "agents", "--json"]]);
    expect(parsed.records).toHaveLength(3);
  });

  test("sessions runs the exact command", async () => {
    const { runner, calls } = fakeRunner(() => ok(fixtureText("bellhop-sessions.json")));
    await runInvocation(runner, { executable: "bellhop", homeDir }, sessions);
    expect(calls.map((c) => [c.executable, ...c.args])).toEqual([
      ["bellhop", "sessions", "--json"],
    ]);
  });

  test("a non-zero exit fails with the source error fields", async () => {
    const { runner } = fakeRunner(() => ({
      exitCode: 3,
      stdout: fixtureText("hand-bellhop-error.json"),
      stderr: "",
    }));
    const failure = await failureOf(
      runInvocation(runner, { executable: `${homeDir}/bin/bellhop`, homeDir }, agents),
    );
    expect(failure.toSourceError()).toEqual({
      source: "bellhop",
      command: "~/bin/bellhop agents --json",
      message: "text-9004",
    });
    expect(failure.exitCode).toBe(3);
  });
});
