import { describe, expect, test } from "vitest";
import { runInvocation } from "../../../src/server/sources/common";
import {
  doctor,
  parseHlsDoctor,
  parseHlsSessions,
  sessions,
} from "../../../src/server/sources/hooklinesinker";
import { fakeRunner, fixture, fixtureText, ok } from "../fixture";

const homeDir = "/opt/example/home";

describe("parseHlsSessions", () => {
  test("sessions fixture keeps each record's shape", () => {
    const parsed = parseHlsSessions(fixture("hls-sessions.json"));
    expect(parsed.warnings).toEqual([]);
    expect(parsed.records).toHaveLength(8);
    expect(parsed.records[0]).toEqual({
      protocol: 1,
      agent: "claude",
      event: "Stop",
      phase: "idle",
      running: true,
      observedAt: "2026-12-10T22:14:41Z",
      session: { id: "sess-0004", title: "text-0004", model: null, effort: "text-0014" },
      process: { startedAt: "2026-12-10T19:25:12Z" },
      git: { repo: "text-0020", branch: "text-0019" },
      activity: { turns: 18, subagents: 0 },
    });
  });

  test("hand-written sessions: protocol 2 and invalid records skipped, sparse record nulled, problems carried", () => {
    const parsed = parseHlsSessions(fixture("hand-hls-sessions.json"));
    expect(parsed.records).toEqual([
      {
        protocol: 1,
        agent: "codex",
        event: null,
        phase: "idle",
        running: null,
        observedAt: "2026-12-10T11:00:00Z",
        session: { id: "sess-9003", title: null, model: null, effort: null },
        process: null,
        git: null,
        activity: null,
      },
    ]);
    expect(parsed.warnings).toEqual(["text-9002", "2 hooklinesinker records skipped"]);
  });

  test("hand-written protocol 2 envelope rejects", () => {
    expect(() => parseHlsSessions(fixture("hand-hls-protocol2.json"))).toThrow(
      "unsupported hooklinesinker protocol: 2",
    );
  });

  test("hand-written empty sessions with problems is an error", () => {
    expect(() => parseHlsSessions(fixture("hand-hls-problems.json"))).toThrow(
      "no sessions: text-9003",
    );
  });
});

test("doctor fixture parses every check", () => {
  const parsed = parseHlsDoctor(fixture("hls-doctor.json"));
  expect(parsed.records).toHaveLength(9);
  expect(parsed.records.filter((c) => !c.ok).map((c) => c.name)).toEqual(["hook_status"]);
});

describe("invocations", () => {
  test("sessions runs the exact command", async () => {
    const { runner, calls } = fakeRunner(() => ok(fixtureText("hls-sessions.json")));
    await runInvocation(runner, { executable: "hooklinesinker", homeDir }, sessions);
    expect(calls.map((c) => [c.executable, ...c.args])).toEqual([
      ["hooklinesinker", "sessions", "--json"],
    ]);
  });

  test("doctor treats exit 1 with JSON as a normal read", async () => {
    const { runner, calls } = fakeRunner(() => ({
      exitCode: 1,
      stdout: fixtureText("hls-doctor.json"),
      stderr: "",
    }));
    const parsed = await runInvocation(runner, { executable: "hooklinesinker", homeDir }, doctor);
    expect(calls.map((c) => c.args)).toEqual([["doctor", "--json"]]);
    expect(parsed.records).toHaveLength(9);
  });
});
