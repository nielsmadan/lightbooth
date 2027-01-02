import { describe, expect, test } from "vitest";
import { createApp } from "../../src/server/app";
import { parseConfig } from "../../src/server/config";
import type { Runner, RunRequest, RunResult } from "../../src/server/run";
import type {
  ClockLogResponse,
  ClockResponse,
  ClockTraceResponse,
  ClockTriggersResponse,
  FleetResponse,
  LimitsResponse,
  RecentResponse,
  UsageResponse,
} from "../../src/shared/api";
import { limitsDocument } from "../limits-document";
import { emptyUsageReport, usageReportDocument } from "../usage-report-document";
import { fixtureText, ok } from "./fixture";

const homeDir = "/opt/example/home";
const LOGIN = "you@example.com";
const START = Date.parse("2026-12-10T22:30:00Z");

const config = parseConfig(
  `
allowed_logins = ["${LOGIN}"]
allowed_hosts = ["*.ts.net"]

[recent]
group = "crew"
clock_handle = "example-clock"

[usage]
enabled = true
`,
  homeDir,
);

const fail = (stderr: string): RunResult => ({ exitCode: 1, stdout: "", stderr });

const USAGE_REPORT = "slimemold usage report --json";

const FIXTURES: Record<string, string> = {
  "bellhop agents --json": "bellhop-agents.json",
  "bellhop sessions --json": "bellhop-sessions.json",
  "hooklinesinker sessions --json": "hls-sessions.json",
  "hooklinesinker doctor --json": "hls-doctor.json",
  "callboard admin conversations --json": "cb-conversations.json",
  "slimemold health --json": "sm-health.json",
  "slimemold selfcheck --json": "sm-selfcheck.json",
  "slimemold policy start-check --json": "sm-start-check.json",
  "slimemold status --json --limit 50": "sm-status.json",
  "slimemold log --json --limit 200": "sm-log-page1.json",
  "slimemold log --json --limit 200 --before=event:1215": "sm-log-page2.json",
  "slimemold trace --json -- slot:gamma__20261212-1305": "sm-trace-slot.json",
  "slimemold trace --json -- nudge:gamma__1797061787-59870b4a": "sm-trace-nudge.json",
};

function keyOf(req: RunRequest): string {
  return [req.executable, ...req.args].join(" ");
}

function defaultResponse(req: RunRequest): RunResult {
  const key = keyOf(req);
  const name = FIXTURES[key];
  if (name) return ok(fixtureText(name));
  if (key.startsWith("callboard admin history example-id-0009")) {
    return ok(fixtureText("cb-history-group.json"));
  }
  if (key.startsWith("callboard admin history")) return ok(fixtureText("cb-history-clock.json"));
  if (key === "rl usage limits --json") return ok(JSON.stringify(limitsDocument));
  if (key === USAGE_REPORT) return ok(JSON.stringify(usageReportDocument));
  if (key.startsWith("slimemold trace --json -- ")) {
    return { exitCode: 2, stdout: fixtureText("sm-trace-not-found.json"), stderr: "" };
  }
  throw new Error(`unexpected command: ${key}`);
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

function setup(appConfig = config) {
  let t = START;
  let clockBroken = false;
  const calls: string[] = [];
  const logs: string[] = [];
  const overrides = new Map<string, (req: RunRequest) => RunResult>();
  const runner: Runner = async (req) => {
    calls.push(keyOf(req));
    const override = [...overrides.entries()].find(([prefix]) => keyOf(req).startsWith(prefix));
    return override ? override[1](req) : defaultResponse(req);
  };
  const app = createApp({
    config: appConfig,
    runners: {
      bellhop: runner,
      hooklinesinker: runner,
      callboard: runner,
      ringleader: runner,
      slimemold: runner,
    },
    peerAddress: () => "127.0.0.1",
    now: () => {
      if (clockBroken) throw new Error("clock broke");
      return t;
    },
    webRoot: null,
    pageToken: "example-token",
    timeZone: "UTC",
    log: (line) => logs.push(line),
    homeDir,
  });
  const get = (path: string, headers: Record<string, string | null> = {}) => {
    const merged: Record<string, string | null> = {
      Host: "127.0.0.1:7480",
      "Tailscale-User-Login": LOGIN,
      ...headers,
    };
    const sent = Object.entries(merged).flatMap(([k, v]) => (v === null ? [] : [[k, v]]));
    return app.request(path, { headers: Object.fromEntries(sent) });
  };
  const post = (path: string) =>
    app.request(path, {
      method: "POST",
      headers: { Host: "127.0.0.1:7480", "Tailscale-User-Login": LOGIN },
    });
  const json = async <T>(path: string): Promise<T> => {
    const res = await get(path);
    expect(res.status).toBe(200);
    return (await res.json()) as T;
  };
  return {
    get,
    post,
    json,
    breakClock: () => {
      clockBroken = true;
    },
    calls,
    logs,
    overrides,
    advance: (ms: number) => {
      t += ms;
    },
  };
}

describe("auth", () => {
  test("a refused request is a 403 JSON error and runs no command", async () => {
    const { get, calls } = setup();
    const res = await get("/api/fleet", { "Tailscale-User-Login": null });
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: "forbidden: login not allowed" });
    expect((await get("/api/fleet", { Host: "evil.example" })).status).toBe(403);
    expect(calls).toEqual([]);
  });

  test("an allowed tailnet host and login reach the API", async () => {
    const { get } = setup();
    const res = await get("/api/fleet", { Host: "x.tailnet-example.ts.net" });
    expect(res.status).toBe(200);
  });

  test("local mode serves /api/fleet to a loopback browser without the identity header", async () => {
    const local = parseConfig(`auth = "local"\n[recent]\ngroup = "crew"\n`, homeDir);
    const { get } = setup(local);
    const res = await get("/api/fleet", { Host: "localhost:7480", "Tailscale-User-Login": null });
    expect(res.status).toBe(200);
    expect(((await res.json()) as FleetResponse).stewards.ok).toBe(true);
  });

  test("static files are behind auth too", async () => {
    const { get } = setup();
    expect((await get("/", { "Tailscale-User-Login": null })).status).toBe(403);
  });
});

describe("/api/fleet", () => {
  test("joins all four sources", async () => {
    const { json } = setup();
    const body = await json<FleetResponse>("/api/fleet");
    expect(body.serverTime).toBe("2026-12-10T22:30:00.000Z");
    expect(body.stewards.ok && body.stewards.data.map((s) => s.name)).toEqual([
      "alpha",
      "beta",
      "gamma",
    ]);
    expect(body.stewards.ok && body.stewards.data[0]?.session?.harness).toBe("codex");
    expect(body.otherSessions.ok && body.otherSessions.data.map((s) => s.id)).toEqual([
      "sess-0008",
      "sess-0007",
      "sess-0006",
      "sess-0005",
      "sess-0004",
    ]);
    expect(body.health.ok && body.health.data[0]?.name).toBe("hook_status");
    expect(body.stewards.fetchedAt).toBe("2026-12-10T22:30:00.000Z");
  });

  test("bellhop agents failing fails stewards while health stays ok", async () => {
    const { json, overrides } = setup();
    overrides.set("bellhop agents", () => ({
      exitCode: 3,
      stdout: fixtureText("hand-bellhop-error.json"),
      stderr: "",
    }));
    const body = await json<FleetResponse>("/api/fleet");
    expect(body.stewards).toMatchObject({
      ok: false,
      error: { source: "bellhop", command: "bellhop agents --json", message: "text-9004" },
    });
    expect(body.health.ok).toBe(true);
    expect(body.otherSessions.ok && body.otherSessions.warnings).toEqual([
      "bellhop unavailable: text-9004",
    ]);
  });

  test("exactly repeated warnings in a part appear once, in first-seen order", async () => {
    const { json, overrides } = setup();
    overrides.set("bellhop agents", () =>
      ok(
        JSON.stringify({
          schema_version: 1,
          warnings: ["w-b", "w-a", "w-b"],
          agents: [],
        }),
      ),
    );
    overrides.set("bellhop sessions", () =>
      ok(JSON.stringify({ schema_version: 1, warnings: ["w-a", "w-c"], sessions: [] })),
    );
    const body = await json<FleetResponse>("/api/fleet");
    expect(body.otherSessions.ok && body.otherSessions.warnings).toEqual(["w-b", "w-a", "w-c"]);
  });

  test("hooklinesinker failing keeps stewards on the bellhop fallback with a warning", async () => {
    const { json, overrides } = setup();
    overrides.set("hooklinesinker sessions", () => fail("hooklinesinker: store locked"));
    const body = await json<FleetResponse>("/api/fleet");
    expect(body.stewards.ok).toBe(true);
    if (!body.stewards.ok) return;
    expect(body.stewards.warnings).toEqual([
      "hooklinesinker unavailable: hooklinesinker: store locked",
    ]);
    expect(body.stewards.data[0]?.session).toMatchObject({
      id: "sess-0001",
      phase: "idle",
      model: null,
    });
    expect(body.otherSessions).toMatchObject({
      ok: false,
      error: { source: "hooklinesinker", command: "hooklinesinker sessions --json" },
    });
  });

  test("an expired value is refreshed before the response when the CLI answers fast", async () => {
    const { json, calls, overrides, advance } = setup();
    await json<FleetResponse>("/api/fleet");
    advance(16_000);
    overrides.set("bellhop agents", () =>
      ok(JSON.stringify({ schema_version: 1, warnings: [], agents: [] })),
    );
    const served = await json<FleetResponse>("/api/fleet");
    expect(served.stewards).toMatchObject({
      ok: true,
      data: [],
      fetchedAt: "2026-12-10T22:30:16.000Z",
    });
    expect(calls).toHaveLength(8);
  });

  test("a refresh failure after a success serves the last value marked stale", async () => {
    const { json, overrides, advance, logs } = setup();
    await json<FleetResponse>("/api/fleet");
    advance(16_000);
    overrides.set("bellhop agents", () => fail("bellhop: daemon unreachable"));
    const body = await json<FleetResponse>("/api/fleet");
    expect(body.stewards).toMatchObject({
      ok: true,
      fetchedAt: "2026-12-10T22:30:00.000Z",
      stale: {
        source: "bellhop",
        command: "bellhop agents --json",
        message: "bellhop: daemon unreachable",
      },
    });
    expect(body.stewards.ok && body.stewards.data).toHaveLength(3);
    expect(logs).toEqual([
      "source failed: bellhop agents --json (exit 1): bellhop: daemon unreachable",
    ]);
  });

  test("ok→fail and fail→ok transitions are each logged once", async () => {
    const { json, overrides, advance, logs } = setup();
    overrides.set("hooklinesinker doctor", () => ({ exitCode: 2, stdout: "", stderr: "boom" }));
    await json("/api/fleet");
    advance(11_000);
    await json("/api/fleet");
    overrides.clear();
    advance(11_000);
    await json("/api/fleet");
    await json("/api/fleet");
    expect(logs).toEqual([
      "source failed: hooklinesinker doctor --json (exit 2): boom",
      "source recovered: hooklinesinker doctor --json",
    ]);
  });

  test("a second request within the TTL runs no command", async () => {
    const { json, calls, advance } = setup();
    await json("/api/fleet");
    expect(calls).toHaveLength(4);
    advance(14_000);
    await json("/api/fleet");
    expect(calls).toHaveLength(4);
    advance(2_000);
    await json("/api/fleet");
    expect(calls).toHaveLength(8);
  });

  test("concurrent requests share one load per source", async () => {
    const { json, calls } = setup();
    await Promise.all([json("/api/fleet"), json("/api/fleet")]);
    expect(calls).toHaveLength(4);
  });
});

describe("/api/recent", () => {
  const groupHistory = (calls: string[]) =>
    calls.filter((c) => c.startsWith("callboard admin history example-id-0009"));

  test("serves the group's messages and the clock wakes", async () => {
    const { json } = setup();
    const body = await json<RecentResponse>("/api/recent");
    expect(body.group?.ok).toBe(true);
    if (!body.group?.ok || !body.clockWakes?.ok) throw new Error("expected ok parts");
    expect(body.group.data).toMatchObject({
      id: "example-id-0009",
      name: "crew",
      members: ["alpha", "beta", "gamma", "delta"],
    });
    expect(body.group.data.messages).toHaveLength(30);
    expect(body.clockWakes.data.map((w) => w.steward)).toEqual(["gamma", "beta", "alpha"]);
  });

  test("group history is refetched only when last.seq changes", async () => {
    const { json, calls, overrides, advance } = setup();
    await json("/api/recent");
    expect(groupHistory(calls)).toHaveLength(1);
    advance(26_000);
    await json("/api/recent");
    expect(calls.filter((c) => c === "callboard admin conversations --json")).toHaveLength(2);
    expect(groupHistory(calls)).toHaveLength(1);

    const bumped = JSON.parse(fixtureText("cb-conversations.json"));
    bumped.conversations.find((c: { id: string }) => c.id === "example-id-0009").last.seq = 300;
    overrides.set("callboard admin conversations", () => ok(JSON.stringify(bumped)));
    advance(26_000);
    await json("/api/recent");
    expect(groupHistory(calls)).toHaveLength(2);
  });

  test("a failed history refresh after a good one serves the old messages marked stale", async () => {
    const { json, overrides, advance } = setup();
    const first = await json<RecentResponse>("/api/recent");
    if (!first.group?.ok) throw new Error("expected ok group");

    const bumped = JSON.parse(fixtureText("cb-conversations.json"));
    bumped.conversations.find((c: { id: string }) => c.id === "example-id-0009").last.seq = 300;
    overrides.set("callboard admin conversations", () => ok(JSON.stringify(bumped)));
    overrides.set("callboard admin history example-id-0009", () => fail("callboard: locked"));
    advance(26_000);
    const body = await json<RecentResponse>("/api/recent");
    expect(body.group).toMatchObject({
      ok: true,
      fetchedAt: "2026-12-10T22:30:00.000Z",
      stale: {
        source: "callboard",
        command: "callboard admin history example-id-0009 --limit 30 --json --messages-only",
        message: "callboard: locked",
      },
    });
    expect(body.group?.ok && body.group.data.messages).toEqual(first.group.data.messages);
  });

  test("a conversation that leaves the list drops its cached history", async () => {
    const { json, calls, overrides, advance } = setup();
    await json("/api/recent");
    const without = JSON.parse(fixtureText("cb-conversations.json"));
    without.conversations = without.conversations.filter(
      (c: { id: string }) => c.id !== "example-id-0009",
    );
    overrides.set("callboard admin conversations", () => ok(JSON.stringify(without)));
    advance(26_000);
    await json("/api/recent");
    overrides.clear();
    advance(26_000);
    await json("/api/recent");
    expect(groupHistory(calls)).toHaveLength(2);
  });

  test("a clock DM whose last message is not the clock's takes its wake from history", async () => {
    const { json, calls, overrides } = setup();
    const convs = JSON.parse(fixtureText("cb-conversations.json"));
    for (const id of ["example-id-0007", "example-id-0008"]) {
      convs.conversations.find((c: { id: string }) => c.id === id).last.sender = "example-handle";
    }
    overrides.set("callboard admin conversations", () => ok(JSON.stringify(convs)));
    const historyOf = (id: string, body: string) => {
      const h = JSON.parse(fixtureText("cb-history-clock.json"));
      h.messages = [{ ...h.messages[0], id: `msg-${body}`, conversation_id: id, body }];
      return ok(JSON.stringify(h));
    };
    overrides.set("callboard admin history example-id-0007", () =>
      historyOf("example-id-0007", "from-beta"),
    );
    overrides.set("callboard admin history example-id-0008", () =>
      historyOf("example-id-0008", "from-alpha"),
    );
    const body = await json<RecentResponse>("/api/recent");
    if (!body.clockWakes?.ok) throw new Error("expected ok clock");
    expect(calls.filter((c) => /^callboard admin history example-id-000[78] /.test(c))).toEqual([
      "callboard admin history example-id-0007 --limit 30 --json --messages-only",
      "callboard admin history example-id-0008 --limit 30 --json --messages-only",
    ]);
    expect(body.clockWakes.data.map((w) => [w.steward, w.body])).toEqual([
      ["gamma", "text-0055"],
      ["alpha", "from-alpha"],
      ["beta", "from-beta"],
    ]);
  });

  test("a failing clock history names the steward and keeps the other wakes", async () => {
    const { json, overrides } = setup();
    const convs = JSON.parse(fixtureText("cb-conversations.json"));
    convs.conversations.find((c: { id: string }) => c.id === "example-id-0007").last.sender =
      "example-handle";
    overrides.set("callboard admin conversations", () => ok(JSON.stringify(convs)));
    overrides.set("callboard admin history example-id-0007", () => fail("callboard: locked"));
    const body = await json<RecentResponse>("/api/recent");
    if (!body.clockWakes?.ok) throw new Error("expected ok clock");
    expect(body.clockWakes.warnings).toEqual([
      "callboard history for beta unavailable: callboard: locked",
    ]);
    expect(body.clockWakes.data.map((w) => w.steward)).toEqual(["gamma", "alpha"]);
  });

  test("group history is refetched after five minutes even when last.seq is unchanged", async () => {
    const { json, calls, advance } = setup();
    await json("/api/recent");
    advance(299_000);
    await json("/api/recent");
    expect(groupHistory(calls)).toHaveLength(1);
    advance(2_000);
    await json("/api/recent");
    await settle();
    expect(groupHistory(calls)).toHaveLength(2);
  });

  test("a missing group is an error part", async () => {
    const { json, overrides } = setup();
    const renamed = JSON.parse(fixtureText("cb-conversations.json"));
    renamed.conversations.find((c: { id: string }) => c.id === "example-id-0009").name =
      "example-other";
    overrides.set("callboard admin conversations", () => ok(JSON.stringify(renamed)));
    const body = await json<RecentResponse>("/api/recent");
    expect(body.group).toMatchObject({
      ok: false,
      error: {
        source: "callboard",
        command: "callboard admin conversations --json",
        message: "group not found: crew",
      },
    });
    expect(body.clockWakes?.ok).toBe(true);
  });

  test("without a clock handle the clock is null and bellhop is not run", async () => {
    const noClock = parseConfig(
      `allowed_logins = ["${LOGIN}"]\n[recent]\ngroup = "crew"\n`,
      homeDir,
    );
    const { json, calls } = setup(noClock);
    const body = await json<RecentResponse>("/api/recent");
    expect(body.clockWakes).toBeNull();
    expect(body.group?.ok).toBe(true);
    expect(calls.filter((c) => c.startsWith("bellhop"))).toEqual([]);
  });

  test("without a group, group is null and clock wakes still load", async () => {
    const noGroup = parseConfig(
      `allowed_logins = ["${LOGIN}"]\n[recent]\nclock_handle = "example-clock"\n`,
      homeDir,
    );
    const { json } = setup(noGroup);
    const body = await json<RecentResponse>("/api/recent");
    expect(body.group).toBeNull();
    expect(body.clockWakes?.ok).toBe(true);
  });

  test("without group or clock handle, both are null and no CLI is run", async () => {
    const neither = parseConfig(`allowed_logins = ["${LOGIN}"]\n`, homeDir);
    const { json, calls } = setup(neither);
    const body = await json<RecentResponse>("/api/recent");
    expect(body.group).toBeNull();
    expect(body.clockWakes).toBeNull();
    expect(calls).toEqual([]);
  });
});

type ServedUsage = Extract<UsageResponse, { off?: false }>;

describe("/api/usage", () => {
  test("is off without running a command when the config turns it off", async () => {
    const { json, calls } = setup({ ...config, usage: { enabled: false } });
    expect(await json<UsageResponse>("/api/usage")).toEqual({
      serverTime: new Date(START).toISOString(),
      off: true,
    });
    expect(calls).toEqual([]);
  });

  test("serves the saved report from one fixed command", async () => {
    const { json, calls } = setup();
    const { report } = await json<ServedUsage>("/api/usage");
    if (!report.ok) throw new Error("expected an ok part");
    expect(report.data).toMatchObject({
      status: "ok",
      zone: "Europe/Berlin",
      days: ["2026-12-08", "2026-12-09"],
      notes: ["coverage_partial"],
    });
    expect(report.data.rows[0]).toEqual({
      day: "2026-12-08",
      agent: "alpha",
      project: null,
      harness: "claude",
      model: "example-model-a",
      input: 10,
      output: 20,
      cacheRead: 300,
      cacheWrite: 40,
      cost: null,
      costPartial: false,
    });
    expect(calls).toEqual([USAGE_REPORT]);
  });

  test.each(["missing", "paused", "unconfigured", "unreadable"])(
    "serves the %s status as a readable report",
    async (status) => {
      const { json, overrides } = setup();
      overrides.set(USAGE_REPORT, () => ok(JSON.stringify(emptyUsageReport(status))));
      const { report } = await json<ServedUsage>("/api/usage");
      expect(report).toMatchObject({ ok: true, data: { status, days: [], generatedAt: null } });
    },
  );

  test.each([
    ["a failed command", () => fail("slimemold: no such command"), "slimemold: no such command"],
    ["text that is not JSON", () => ok("example"), "output is not valid JSON"],
    [
      "an unknown schema version",
      () => ok(JSON.stringify({ ...usageReportDocument, schema_version: 2 })),
      "unsupported schema_version 2",
    ],
  ])("%s is a source error", async (_name, respond, message) => {
    const { json, overrides } = setup();
    overrides.set(USAGE_REPORT, respond);
    const { report } = await json<ServedUsage>("/api/usage");
    expect(report).toMatchObject({
      ok: false,
      error: { source: "slimemold", command: USAGE_REPORT, message },
    });
  });
});

describe("/api/limits", () => {
  const withSwitches = (usage: boolean, limits: boolean) => ({
    ...config,
    usage: { enabled: usage },
    limits: { enabled: limits },
  });
  type Served = Extract<LimitsResponse, { off?: false }>;

  test("limits are off unless the config turns them on", () => {
    expect(config.limits.enabled).toBe(false);
  });

  test("with limits on and usage off only rl usage limits runs", async () => {
    const { json, calls } = setup(withSwitches(false, true));
    const body = await json<Served>("/api/limits");
    expect(await json<UsageResponse>("/api/usage")).toMatchObject({ off: true });
    expect(body.limits).toMatchObject({
      ok: true,
      data: [
        { label: "Claude Code", windows: [{ label: "5-hour", usedPercent: 42.5 }] },
        { label: "Codex", windows: [] },
      ],
    });
    expect(calls).toEqual(["rl usage limits --json"]);
  });

  test("with usage on and limits off only the usage report runs", async () => {
    const { json, calls } = setup(withSwitches(true, false));
    expect(await json<LimitsResponse>("/api/limits")).toEqual({
      serverTime: new Date(START).toISOString(),
      off: true,
    });
    await json("/api/usage");
    expect(calls).toEqual([USAGE_REPORT]);
  });

  test("account ids and diagnostics stay on the server", async () => {
    const { get } = setup(withSwitches(false, true));
    const text = await (await get("/api/limits")).text();
    expect(text).toContain("Codex");
    expect(text).not.toContain("example-codex");
    expect(text).not.toContain("opt_in_required");
  });

  test("a top-level diagnostic is a source error naming its code", async () => {
    const { json, overrides } = setup(withSwitches(false, true));
    const diagnostic = { code: "list_unreadable", message: "/opt/example/private", retry_at: null };
    overrides.set("rl usage limits", () =>
      ok(JSON.stringify({ ...limitsDocument, diagnostic, results: [] })),
    );
    const body = await json<Served>("/api/limits");
    expect(body.limits).toMatchObject({
      ok: false,
      error: {
        source: "ringleader",
        command: "rl usage limits --json",
        message: "ringleader could not read the accounts (list_unreadable)",
      },
    });
  });
});

describe("/api/clock", () => {
  const slimemoldCalls = (calls: string[]) => calls.filter((c) => c.startsWith("slimemold"));

  test("serves health, self-check, pause and the first log page", async () => {
    const { json, calls } = setup();
    const body = await json<ClockResponse>("/api/clock");
    if (!body.health.ok || !body.selfcheck.ok || !body.pause.ok || !body.log.ok) {
      throw new Error("expected ok parts");
    }
    expect(body.serverTime).toBe("2026-12-10T22:30:00.000Z");
    expect(body.health.data.jobs.map((j) => j.name)).toEqual(["clock-tick", "clock-nudge"]);
    expect(body.selfcheck.data.checks.every((c) => c.pass)).toBe(true);
    expect(body.pause.data).toEqual({ decision: "allowed", reason: "text-0010" });
    expect(body.log.data.entries).toHaveLength(200);
    expect(body.log.data.nextBefore).toBe("event:1215");
    expect(calls.toSorted()).toEqual([
      "slimemold health --json",
      "slimemold log --json --limit 200",
      "slimemold policy start-check --json",
      "slimemold selfcheck --json",
    ]);
  });

  test.each([
    [75, "hand-sm-start-paused.json", "paused"],
    [69, "hand-sm-start-unavailable.json", "unavailable"],
  ])("start-check exit %i shows the %s decision", async (exitCode, name, decision) => {
    const { json, overrides } = setup();
    overrides.set("slimemold policy start-check", () => ({
      exitCode,
      stdout: fixtureText(name),
      stderr: "",
    }));
    const body = await json<ClockResponse>("/api/clock");
    expect(body.pause).toMatchObject({ ok: true, data: { decision } });
  });

  test("an unreadable store fails health with its code while the other parts stay ok", async () => {
    const { json, overrides } = setup();
    overrides.set("slimemold health", () => ({
      exitCode: 2,
      stdout: fixtureText("sm-health-unreadable.json"),
      stderr: "",
    }));
    const body = await json<ClockResponse>("/api/clock");
    expect(body.health).toMatchObject({
      ok: false,
      error: {
        source: "slimemold",
        command: "slimemold health --json",
        message: "store_unreadable: text-0011",
        code: "store_unreadable",
      },
    });
    expect([body.selfcheck.ok, body.pause.ok, body.log.ok]).toEqual([true, true, true]);
  });

  test("a missing slimemold fails only the clock parts", async () => {
    const { json, overrides } = setup();
    overrides.set("slimemold", () => {
      throw Object.assign(new Error("spawn slimemold ENOENT"), { code: "ENOENT" });
    });
    const clock = await json<ClockResponse>("/api/clock");
    expect(clock.health).toMatchObject({ ok: false, error: { source: "slimemold" } });
    expect(clock.log.ok).toBe(false);
    const fleet = await json<FleetResponse>("/api/fleet");
    expect([fleet.stewards.ok, fleet.health.ok]).toEqual([true, true]);
  });

  test("an unknown schema_version fails that part", async () => {
    const { json, overrides } = setup();
    overrides.set("slimemold selfcheck", () =>
      ok(JSON.stringify({ ...JSON.parse(fixtureText("sm-selfcheck.json")), schema_version: 2 })),
    );
    const body = await json<ClockResponse>("/api/clock");
    expect(body.selfcheck).toMatchObject({
      ok: false,
      error: { message: "unsupported schema_version 2" },
    });
  });

  test("polling every 30 s reruns the log and start-check but not health or self-check", async () => {
    const { json, calls, advance } = setup();
    await json("/api/clock");
    advance(30_000);
    await json("/api/clock");
    expect(slimemoldCalls(calls).toSorted()).toEqual([
      "slimemold health --json",
      "slimemold log --json --limit 200",
      "slimemold log --json --limit 200",
      "slimemold policy start-check --json",
      "slimemold policy start-check --json",
      "slimemold selfcheck --json",
    ]);
  });
});

describe("/api/clock/log", () => {
  test("serves the page before a cursor", async () => {
    const { json } = setup();
    const body = await json<ClockLogResponse>("/api/clock/log?before=event:1215");
    expect(body.log.ok && body.log.data.entries[0]?.id).toBe("event:1214");
    expect(body.log.ok && body.log.data.nextBefore).toBe("event:1015");
  });

  test.each([
    "",
    "?before=",
    "?before=event:0",
    "?before=event:01",
    "?before=event:9223372036854775808",
    "?before=1215",
    "?before=event:1215%20--limit",
    "?before=--state-dir%3D%2Ftmp",
    "?before=event:1&before=event:2",
  ])("a bad cursor %j is a 400 that runs nothing", async (query) => {
    const { get, calls } = setup();
    const res = await get(`/api/clock/log${query}`);
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      error: "before must be one log cursor such as event:123",
    });
    expect(calls).toEqual([]);
  });

  test("the largest cursor is passed through unchanged", async () => {
    const { get, calls, overrides } = setup();
    overrides.set("slimemold log", () => ok(fixtureText("sm-log-last.json")));
    expect((await get("/api/clock/log?before=event:9223372036854775807")).status).toBe(200);
    expect(calls).toEqual(["slimemold log --json --limit 200 --before=event:9223372036854775807"]);
  });

  test("a cursor the CLI rejects is an error part with the invalid_cursor code", async () => {
    const { json, overrides } = setup();
    overrides.set("slimemold log", () => ({
      exitCode: 2,
      stdout: fixtureText("sm-log-invalid-cursor.json"),
      stderr: "",
    }));
    const body = await json<ClockLogResponse>("/api/clock/log?before=event:5");
    expect(body.log).toEqual({
      ok: false,
      error: {
        source: "slimemold",
        command: "slimemold log --json --limit 200 --before=event:5",
        message: "invalid_cursor: text-0011",
        code: "invalid_cursor",
      },
      fetchedAt: "2026-12-10T22:30:00.000Z",
      warnings: [],
    });
  });
});

describe("/api/clock/triggers", () => {
  test("serves agents and triggers newest first with the status warning", async () => {
    const { json, calls } = setup();
    const body = await json<ClockTriggersResponse>("/api/clock/triggers");
    if (!body.triggers.ok) throw new Error("expected ok triggers");
    expect(body.triggers.warnings).toEqual(["text-0001"]);
    expect(body.triggers.data.agents.map((a) => a.agent)).toEqual(["alpha", "beta", "gamma"]);
    const ats = body.triggers.data.triggers.map((t) => t.at);
    expect(ats).toEqual(ats.toSorted((a, b) => b - a));
    expect(calls).toEqual(["slimemold status --json --limit 50"]);
  });
});

describe("/api/clock/trace", () => {
  const tracePath = (id: string) => `/api/clock/trace/${encodeURIComponent(id)}`;

  test("an id no status or log page named is a 404 that runs nothing", async () => {
    const { get, calls } = setup();
    const res = await get(tracePath("slot:gamma__20261212-1305"));
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "trigger not found" });
    expect(calls).toEqual([]);
  });

  test("a trigger listed by status is traced with its id after --", async () => {
    const { get, json, calls } = setup();
    await json("/api/clock/triggers");
    const body = await json<ClockTraceResponse>(tracePath("slot:gamma__20261212-1305"));
    expect(calls).toEqual([
      "slimemold status --json --limit 50",
      "slimemold trace --json -- slot:gamma__20261212-1305",
    ]);
    if (!body.trace.ok) throw new Error("expected ok trace");
    expect(body.trace.warnings).toEqual(["text-0003"]);
    expect(body.trace.data.links.bellhopMessageIds).toBeNull();
    expect(body.trace.data.actions.map((a) => a.id)).toEqual([
      "event:1403",
      "event:1404",
      "event:1405",
      "event:1406",
      "event:1402",
    ]);
    expect((await get(tracePath("slot:gamma__20261212-9999"))).status).toBe(404);
    expect(calls).toHaveLength(2);
  });

  test("a trigger named only on an older log page is traced", async () => {
    const { json } = setup();
    await json("/api/clock/log?before=event:1215");
    const body = await json<ClockTraceResponse>(tracePath("nudge:gamma__1797061787-59870b4a"));
    expect(body.trace.ok && body.trace.data.links.bellhopMessageIds).toEqual([]);
  });

  test("a listed trigger the CLI no longer finds is a 404", async () => {
    const { get, json, overrides } = setup();
    const status = JSON.parse(fixtureText("sm-status.json"));
    status.triggers[0].id = "example-id-0001";
    overrides.set("slimemold status", () => ok(JSON.stringify(status)));
    await json("/api/clock/triggers");
    const res = await get(tracePath("example-id-0001"));
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "trigger not found" });
  });

  test("an id with a slash or option-like text is passed as one argument", async () => {
    const { get, json, calls, overrides } = setup();
    const status = JSON.parse(fixtureText("sm-status.json"));
    status.triggers[0].id = "--state-dir=/opt/example/x";
    overrides.set("slimemold status", () => ok(JSON.stringify(status)));
    overrides.set("slimemold trace", () => ok(fixtureText("sm-trace-slot.json")));
    await json("/api/clock/triggers");
    expect((await get(tracePath("--state-dir=/opt/example/x"))).status).toBe(200);
    expect(calls.at(-1)).toBe("slimemold trace --json -- --state-dir=/opt/example/x");
  });
});

describe("polling at the UI's intervals", () => {
  test("polling /api/recent every 30 s shows each new group message on the next poll", async () => {
    const { json, overrides, advance } = setup();
    const seen = [];
    for (const seq of [301, 302, 303]) {
      const convs = JSON.parse(fixtureText("cb-conversations.json"));
      convs.conversations.find((c: { id: string }) => c.id === "example-id-0009").last.seq = seq;
      overrides.set("callboard admin conversations", () => ok(JSON.stringify(convs)));
      overrides.set("callboard admin history example-id-0009", () => {
        const history = JSON.parse(fixtureText("cb-history-group.json"));
        history.messages = [{ ...history.messages[0], seq, body: `text-${seq}` }];
        return ok(JSON.stringify(history));
      });
      const body = await json<RecentResponse>("/api/recent");
      seen.push(body.group?.ok && body.group.data.messages.map((m) => m.body));
      advance(30_000);
    }
    expect(seen).toEqual([["text-301"], ["text-302"], ["text-303"]]);
  });

  test("polling /api/usage every five minutes shows each new report on the next poll", async () => {
    const { json, overrides, advance } = setup();
    const seen = [];
    for (const day of ["2026-12-07", "2026-12-08", "2026-12-09"]) {
      overrides.set(USAGE_REPORT, () =>
        ok(JSON.stringify({ ...usageReportDocument, days: [day], rows: [], coverage: [] })),
      );
      const { report } = await json<ServedUsage>("/api/usage");
      seen.push(...(report.ok ? report.data.days : []));
      advance(300_000);
    }
    expect(seen).toEqual(["2026-12-07", "2026-12-08", "2026-12-09"]);
  });
});

describe("routing", () => {
  test("unknown /api paths are 404 JSON", async () => {
    const res = await setup().get("/api/nope");
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "not found" });
  });

  test("a page without a web root is 404 JSON", async () => {
    const res = await setup().get("/");
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "not found" });
  });

  test("a method no route takes is 404 JSON", async () => {
    const { post } = setup();
    const res = await post("/");
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "not found" });
  });

  test("an error while answering is a 500 JSON error and is logged", async () => {
    const { get, breakClock, logs } = setup();
    breakClock();
    const res = await get("/api/fleet");
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: "internal error" });
    expect(logs).toEqual(["request failed: GET /api/fleet: clock broke"]);
  });
});

test("work endpoint reports an unavailable command", async () => {
  const { overrides, json, calls } = setup();
  overrides.set("slimemold work --json", () => fail("unknown command work"));
  const response = await json<import("../../src/shared/api").WorkResponse>("/api/work");
  expect(response.work.ok).toBe(false);
  if (response.work.ok) throw new Error("expected source failure");
  expect(response.work.error.message).toContain("unknown command work");
  expect(calls).toContain("slimemold work --json");
});
