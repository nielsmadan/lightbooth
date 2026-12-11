import { describe, expect, test } from "vitest";
import { parseConfig } from "../../src/server/config";
import { createFeeds } from "../../src/server/feeds";
import type { RunRequest, RunResult } from "../../src/server/run";
import type { SourceName } from "../../src/shared/api";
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
`,
  homeDir,
);

const FIXTURES: Record<string, string> = {
  "agents --json": "bellhop-agents.json",
  "sessions --json": "bellhop-sessions.json",
  "doctor --json": "hls-doctor.json",
  "admin conversations --json": "cb-conversations.json",
  "admin history": "cb-history-group.json",
  "usage windows --json": "rl-windows.json",
  "usage --since": "rl-usage.json",
};

function respond(source: SourceName, req: RunRequest): RunResult {
  const args = req.args.join(" ");
  if (source === "hooklinesinker" && args === "sessions --json") {
    return ok(fixtureText("hls-sessions.json"));
  }
  const name = Object.entries(FIXTURES).find(([prefix]) => args.startsWith(prefix))?.[1];
  if (!name) throw new Error(`unexpected command: ${args}`);
  return ok(fixtureText(name));
}

function setup() {
  let t = START;
  const logs: string[] = [];
  const failing = new Set<SourceName>();
  const fake = (source: SourceName) =>
    fakeRunner((req) =>
      failing.has(source) ? { exitCode: 1, stdout: "", stderr: "down" } : respond(source, req),
    );
  const runners = {
    bellhop: fake("bellhop"),
    hooklinesinker: fake("hooklinesinker"),
    callboard: fake("callboard"),
    ringleader: fake("ringleader"),
  };
  const feeds = createFeeds(config, {
    runners: {
      bellhop: runners.bellhop.runner,
      hooklinesinker: runners.hooklinesinker.runner,
      callboard: runners.callboard.runner,
      ringleader: runners.ringleader.runner,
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
      feeds.windows(),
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
      ringleader: ["/opt/example/bin/rl usage", "/opt/example/bin/rl usage"],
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

  test("the usage feed is named after the default rl usage run of the current window", async () => {
    const { feeds, logs, failing, advance } = setup();
    failing.add("ringleader");
    await feeds.usage();
    failing.clear();
    advance(10_000);
    const usage = await feeds.usage();
    const command = "/opt/example/bin/rl usage --since 2026-12-04 --by source --json";
    expect(usage.feed).toEqual({ source: "ringleader", command });
    expect(logs).toEqual([
      `source failed: ${command} (exit 1): down`,
      `source recovered: ${command}`,
    ]);
  });
});
