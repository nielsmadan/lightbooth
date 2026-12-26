import { describe, expect, test } from "vitest";
import { parseConfig } from "../../src/server/config";
import { createFeeds } from "../../src/server/feeds";
import type { RunRequest, RunResult } from "../../src/server/run";
import type { SourceName } from "../../src/shared/api";
import { limitsDocument } from "../limits-document";
import { usageReportDocument } from "../usage-report-document";
import { fakeRunner, fixtureText, ok } from "./fixture";

const homeDir = "/opt/example/home";
const START = Date.parse("2026-12-10T22:30:00Z");

const config = parseConfig(
  `
allowed_logins = ["you@example.com"]

[recent]
group = "crew"

[commands]
bellhop = "/opt/example/bin/bellhop"
hooklinesinker = "/opt/example/bin/hls"
callboard = "/opt/example/bin/cb"
ringleader = "/opt/example/bin/rl"
slimemold = "/opt/example/bin/slimemold"
`,
  homeDir,
);

const FIXTURES: Record<string, string> = {
  "agents --json": "bellhop-agents.json",
  "sessions --json": "bellhop-sessions.json",
  "doctor --json": "hls-doctor.json",
  "admin conversations --json": "cb-conversations.json",
  "admin history": "cb-history-group.json",
};

const SLIMEMOLD: Record<string, string> = {
  "health --json": "sm-health.json",
  "selfcheck --json": "sm-selfcheck.json",
  "policy start-check --json": "sm-start-check.json",
  "status --json --limit 50": "sm-status.json",
  "log --json --limit 200": "sm-log-page1.json",
  "log --json --limit 200 --before=event:1215": "sm-log-page2.json",
};

function respondSlimemold(args: string): RunResult {
  if (args.startsWith("trace --json -- ")) return ok(fixtureText("sm-trace-slot.json"));
  if (args === "usage report --json") return ok(JSON.stringify(usageReportDocument));
  const name = SLIMEMOLD[args];
  if (!name) throw new Error(`unexpected command: ${args}`);
  return ok(fixtureText(name));
}

function respond(source: SourceName, req: RunRequest): RunResult {
  const args = req.args.join(" ");
  if (source === "slimemold") return respondSlimemold(args);
  if (source === "hooklinesinker" && args === "sessions --json") {
    return ok(fixtureText("hls-sessions.json"));
  }
  if (args === "usage limits --json") return ok(JSON.stringify(limitsDocument));
  const name = Object.entries(FIXTURES).find(([prefix]) => args.startsWith(prefix))?.[1];
  if (!name) throw new Error(`unexpected command: ${args}`);
  return ok(fixtureText(name));
}

function setup() {
  let t = START;
  const logs: string[] = [];
  const failing = new Set<SourceName>();
  const overrides = new Map<string, () => RunResult>();
  const fake = (source: SourceName) =>
    fakeRunner((req) => {
      if (failing.has(source)) return { exitCode: 1, stdout: "", stderr: "down" };
      return overrides.get(req.args.join(" "))?.() ?? respond(source, req);
    });
  const runners = {
    bellhop: fake("bellhop"),
    hooklinesinker: fake("hooklinesinker"),
    callboard: fake("callboard"),
    ringleader: fake("ringleader"),
    slimemold: fake("slimemold"),
  };
  const feeds = createFeeds(config, {
    runners: {
      bellhop: runners.bellhop.runner,
      hooklinesinker: runners.hooklinesinker.runner,
      callboard: runners.callboard.runner,
      ringleader: runners.ringleader.runner,
      slimemold: runners.slimemold.runner,
    },
    now: () => t,
    log: (line) => logs.push(line),
    homeDir,
  });
  return {
    feeds,
    runners,
    logs,
    failing,
    overrides,
    advance: (ms: number) => {
      t += ms;
    },
  };
}

describe("createFeeds", () => {
  test("each feed runs its source's configured command through that source's runner", async () => {
    const { feeds, runners } = setup();
    await Promise.all([
      feeds.agents(),
      feeds.bellhopSessions(),
      feeds.hlsSessions(),
      feeds.hlsDoctor(),
      feeds.conversations(),
      feeds.history.get("example-id-0009", 1),
      feeds.usage(),
      feeds.limits(),
      feeds.clockHealth(),
      feeds.clockSelfCheck(),
      feeds.startCheck(),
      feeds.clockStatus(),
      feeds.clockLog(null),
    ]);
    const seen = Object.fromEntries(
      Object.entries(runners).map(([source, { calls }]) => [
        source,
        calls.map((c) => [c.executable, c.args[0]].join(" ")),
      ]),
    );
    expect(seen).toEqual({
      bellhop: ["/opt/example/bin/bellhop agents", "/opt/example/bin/bellhop sessions"],
      hooklinesinker: ["/opt/example/bin/hls sessions", "/opt/example/bin/hls doctor"],
      callboard: ["/opt/example/bin/cb admin", "/opt/example/bin/cb admin"],
      ringleader: ["/opt/example/bin/rl usage"],
      slimemold: [
        "/opt/example/bin/slimemold usage",
        "/opt/example/bin/slimemold health",
        "/opt/example/bin/slimemold selfcheck",
        "/opt/example/bin/slimemold policy",
        "/opt/example/bin/slimemold status",
        "/opt/example/bin/slimemold log",
      ],
    });
  });

  test("a history result names callboard and that conversation's history command", async () => {
    const { feeds } = setup();
    const history = await feeds.history.get("example-id-0009", 1);
    expect(history.feed).toEqual({
      source: "callboard",
      command:
        "/opt/example/bin/cb admin history example-id-0009 --limit 30 --json --messages-only",
    });
  });

  test("history failures and recoveries are logged once per conversation with its command", async () => {
    const { feeds, logs, failing, advance } = setup();
    failing.add("callboard");
    await feeds.history.get("example-id-0009", 1);
    await feeds.history.get("example-id-0009", 1);
    failing.clear();
    advance(10_000);
    await feeds.history.get("example-id-0009", 1);
    const command =
      "/opt/example/bin/cb admin history example-id-0009 --limit 30 --json --messages-only";
    expect(logs).toEqual([
      `source failed: ${command} (exit 1): down`,
      `source recovered: ${command}`,
    ]);
  });

  test("the usage feed is named after the saved report and logs its failure and recovery", async () => {
    const { feeds, logs, failing, advance } = setup();
    failing.add("slimemold");
    await feeds.usage();
    failing.clear();
    advance(10_000);
    const usage = await feeds.usage();
    const command = "/opt/example/bin/slimemold usage report --json";
    expect(usage.feed).toEqual({ source: "slimemold", command });
    expect(logs).toEqual([
      `source failed: ${command} (exit 1): down`,
      `source recovered: ${command}`,
    ]);
  });
});

describe("clock feeds", () => {
  const slimemoldCalls = (runners: ReturnType<typeof setup>["runners"]) =>
    runners.slimemold.calls.map((c) => c.args.join(" "));

  const statusWith = (triggerIds: string[]): RunResult =>
    ok(
      JSON.stringify({
        schema_version: 1,
        status: "ok",
        warnings: [],
        agents: [],
        triggers: triggerIds.map((id) => ({
          id,
          at: 1,
          kind: null,
          source: null,
          target: null,
          actions: [],
        })),
      }),
    );

  test.each([
    ["clockHealth", 60_000],
    ["clockSelfCheck", 300_000],
    ["startCheck", 15_000],
    ["clockStatus", 30_000],
  ] as const)("%s is cached for %i ms", async (name, ttl) => {
    const { feeds, runners, advance } = setup();
    await feeds[name]();
    advance(ttl - 1);
    await feeds[name]();
    expect(runners.slimemold.calls).toHaveLength(1);
    advance(1);
    await feeds[name]();
    expect(runners.slimemold.calls).toHaveLength(2);
  });

  test("each log page is cached for 30 s under its own cursor", async () => {
    const { feeds, runners, advance } = setup();
    await feeds.clockLog(null);
    const older = await feeds.clockLog("event:1215");
    await feeds.clockLog("event:1215");
    advance(29_999);
    await feeds.clockLog(null);
    await feeds.clockLog("event:1215");
    expect(slimemoldCalls(runners)).toEqual([
      "log --json --limit 200",
      "log --json --limit 200 --before=event:1215",
    ]);
    expect(older.feed).toEqual({
      source: "slimemold",
      command: "/opt/example/bin/slimemold log --json --limit 200 --before=event:1215",
    });
    advance(1);
    await feeds.clockLog("event:1215");
    expect(slimemoldCalls(runners)).toHaveLength(3);
  });

  test("a trace is refused without a run until status or a log page names its trigger", async () => {
    const { feeds, runners } = setup();
    expect(await feeds.clockTrace("slot:gamma__20261212-1305")).toBeNull();
    expect(runners.slimemold.calls).toEqual([]);
    await feeds.clockStatus();
    const traced = await feeds.clockTrace("slot:gamma__20261212-1305");
    expect(traced?.ok).toBe(true);
    expect(slimemoldCalls(runners)).toEqual([
      "status --json --limit 50",
      "trace --json -- slot:gamma__20261212-1305",
    ]);
  });

  test("status agents' last triggers and log entries' triggers are allowed", async () => {
    const { feeds, overrides } = setup();
    const agentsOnly = JSON.parse(fixtureText("sm-status.json"));
    agentsOnly.triggers = [];
    overrides.set("status --json --limit 50", () => ok(JSON.stringify(agentsOnly)));
    expect(await feeds.clockTrace("nudge:alpha__1797054569-c767edd2")).toBeNull();
    await feeds.clockStatus();
    expect(await feeds.clockTrace("nudge:alpha__1797054569-c767edd2")).not.toBeNull();
    expect(await feeds.clockTrace("nudge:gamma__1797061787-59870b4a")).toBeNull();
    await feeds.clockLog("event:1215");
    expect(await feeds.clockTrace("nudge:gamma__1797061787-59870b4a")).not.toBeNull();
  });

  test("a trigger stays allowed after a later status no longer lists it", async () => {
    const { feeds, overrides, advance } = setup();
    await feeds.clockStatus();
    overrides.set("status --json --limit 50", () => statusWith(["example-id-0001"]));
    advance(30_000);
    await feeds.clockStatus();
    expect(await feeds.clockTrace("slot:gamma__20261212-1305")).not.toBeNull();
  });

  test("the oldest of more than 2000 known triggers is forgotten", async () => {
    const { feeds, overrides, advance } = setup();
    const ids = Array.from({ length: 2_001 }, (_, i) => `example-id-${i}`);
    overrides.set("status --json --limit 50", () => statusWith(ids.slice(0, 1)));
    await feeds.clockStatus();
    overrides.set("status --json --limit 50", () => statusWith(ids.slice(1)));
    advance(30_000);
    await feeds.clockStatus();
    expect(await feeds.clockTrace("example-id-0")).toBeNull();
    expect(await feeds.clockTrace("example-id-1")).not.toBeNull();
  });
});
