import { describe, expect, test } from "vitest";
import { SourceFailure } from "../../src/server/errors";
import type { Runner, RunRequest, RunResult } from "../../src/server/run";
import { fetchBellhopAgents } from "../../src/server/sources/bellhop";
import { fetchHistory } from "../../src/server/sources/callboard";
import { fetchHlsDoctor, fetchHlsSessions } from "../../src/server/sources/hooklinesinker";
import {
  fetchUsage,
  fetchWindows,
  USAGE_ENV_STRIP,
  usageSince,
} from "../../src/server/sources/ringleader";
import { fixtureText, ok } from "./fixture";

const homeDir = "/opt/example/home";

function fakeRunner(respond: (req: RunRequest) => RunResult | Error) {
  const calls: RunRequest[] = [];
  const runner: Runner = async (req) => {
    calls.push(req);
    const result = respond(req);
    if (result instanceof Error) throw result;
    return result;
  };
  return { runner, calls };
}

async function failureOf(promise: Promise<unknown>): Promise<SourceFailure> {
  const error = await promise.then(
    () => null,
    (e: unknown) => e,
  );
  if (!(error instanceof SourceFailure)) throw new Error(`expected SourceFailure, got ${error}`);
  return error;
}

describe("fetchers", () => {
  test("bellhop agents runs the exact command and parses its output", async () => {
    const { runner, calls } = fakeRunner(() => ok(fixtureText("bellhop-agents.json")));
    const parsed = await fetchBellhopAgents(runner, { command: "bellhop", homeDir });
    expect(calls.map((c) => [c.command, ...c.args])).toEqual([["bellhop", "agents", "--json"]]);
    expect(parsed.records).toHaveLength(3);
  });

  test("a non-zero exit fails with the source error fields", async () => {
    const { runner } = fakeRunner(() => ({
      exitCode: 3,
      stdout: fixtureText("hand-bellhop-error.json"),
      stderr: "",
    }));
    const failure = await failureOf(
      fetchBellhopAgents(runner, { command: `${homeDir}/bin/bellhop`, homeDir }),
    );
    expect(failure.toSourceError()).toEqual({
      source: "bellhop",
      command: "~/bin/bellhop agents --json",
      message: "text-9004",
    });
  });

  test("a missing command fails with the not-found message", async () => {
    const { runner } = fakeRunner(() =>
      Object.assign(new Error("spawn hooklinesinker ENOENT"), { code: "ENOENT" }),
    );
    const failure = await failureOf(
      fetchHlsSessions(runner, { command: "hooklinesinker", homeDir }),
    );
    expect(failure.message).toMatch(/^command not found: hooklinesinker;/);
  });

  test("hooklinesinker doctor treats exit 1 with JSON as a normal read", async () => {
    const { runner } = fakeRunner(() => ({
      exitCode: 1,
      stdout: fixtureText("hls-doctor.json"),
      stderr: "",
    }));
    const parsed = await fetchHlsDoctor(runner, { command: "hooklinesinker", homeDir });
    expect(parsed.records).toHaveLength(9);
  });

  test("exit 0 with output that is not JSON fails", async () => {
    const { runner } = fakeRunner(() => ok("hello"));
    const failure = await failureOf(
      fetchHlsSessions(runner, { command: "hooklinesinker", homeDir }),
    );
    expect(failure.message).toBe("output is not valid JSON");
  });

  test("exit 1 with non-JSON stdout reports the last stderr line", async () => {
    const { runner } = fakeRunner(() => ({
      exitCode: 1,
      stdout: "",
      stderr: "Traceback\nboom happened\n",
    }));
    const failure = await failureOf(fetchHlsDoctor(runner, { command: "hooklinesinker", homeDir }));
    expect(failure.message).toBe("boom happened");
  });

  test("callboard history passes the conversation id and limit", async () => {
    const { runner, calls } = fakeRunner(() => ok(fixtureText("cb-history-clock.json")));
    await fetchHistory(runner, { command: "callboard", homeDir }, "example-id-0001");
    expect(calls[0]?.args).toEqual([
      "admin",
      "history",
      "example-id-0001",
      "--limit",
      "30",
      "--json",
      "--messages-only",
    ]);
  });
});

describe("ringleader fetcher", () => {
  const now = Date.parse("2026-12-10T15:00:00Z");
  const homes = [
    { source: "codex" as const, dir: "/opt/example/codex-home" },
    { source: "pi" as const, dir: "/opt/example/pi/agent" },
  ];
  const stripped = Object.fromEntries(USAGE_ENV_STRIP.map((key) => [key, undefined]));

  test("since is the UTC day usageDays - 1 before today", () => {
    expect(usageSince(now, 7)).toBe("2026-12-04");
    expect(usageSince(Date.parse("2026-12-10T23:59:59Z"), 1)).toBe("2026-12-10");
    expect(usageSince(Date.parse("2026-03-01T00:00:00Z"), 2)).toBe("2026-02-28");
  });

  test("one default run plus one per home, each with the strip list and its override", async () => {
    const { runner, calls } = fakeRunner(() => ok(fixtureText("rl-usage.json")));
    const runs = await fetchUsage(runner, { command: "rl", homeDir }, { homes, days: 7, now });

    expect(calls.map((c) => c.args)).toEqual([
      ["usage", "--since", "2026-12-04", "--by", "source", "--json"],
      ["usage", "--since", "2026-12-04", "--source", "codex", "--by", "source", "--json"],
      ["usage", "--since", "2026-12-04", "--source", "pi", "--by", "source", "--json"],
    ]);
    expect(calls.map((c) => c.env)).toEqual([
      stripped,
      { ...stripped, CODEX_HOME: "/opt/example/codex-home" },
      { ...stripped, PI_CODING_AGENT_DIR: "/opt/example/pi/agent" },
    ]);
    expect(runs.map((r) => r.home)).toEqual([null, ...homes]);
    expect(runs[0]?.usage.totalTokens).toBe(639257975);
  });

  test("a claude home overrides CLAUDE_CONFIG_DIR", async () => {
    const { runner, calls } = fakeRunner(() => ok(fixtureText("rl-usage.json")));
    const claudeHome = { source: "claude" as const, dir: "/opt/example/claude-home" };
    await fetchUsage(runner, { command: "rl", homeDir }, { homes: [claudeHome], days: 7, now });
    expect(calls[1]?.env).toEqual({ ...stripped, CLAUDE_CONFIG_DIR: "/opt/example/claude-home" });
  });

  test("any failing run fails the whole fetch", async () => {
    const { runner } = fakeRunner((req) =>
      req.args.includes("--source")
        ? { exitCode: 2, stdout: "", stderr: "no such home\n" }
        : ok(fixtureText("rl-usage.json")),
    );
    const failure = await failureOf(
      fetchUsage(runner, { command: "rl", homeDir }, { homes, days: 7, now }),
    );
    expect(failure.message).toBe("no such home");
    expect(failure.source).toBe("ringleader");
  });

  test("windows runs once with the stripped environment", async () => {
    const { runner, calls } = fakeRunner(() => ok(fixtureText("rl-windows.json")));
    const parsed = await fetchWindows(runner, { command: "rl", homeDir });
    expect(calls.map((c) => [c.args, c.env])).toEqual([[["usage", "windows", "--json"], stripped]]);
    expect(parsed.records).toHaveLength(2);
  });
});
