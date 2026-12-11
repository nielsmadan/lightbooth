import { describe, expect, test } from "vitest";
import { createApp } from "../../src/server/app";
import { parseConfig } from "../../src/server/config";
import type { Runner, RunRequest, RunResult } from "../../src/server/run";
import type { FleetResponse, RecentResponse, UsageResponse } from "../../src/shared/api";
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
days = 7
`,
  homeDir,
);

const fail = (stderr: string): RunResult => ({ exitCode: 1, stdout: "", stderr });

const FIXTURES: Record<string, string> = {
  "bellhop agents --json": "bellhop-agents.json",
  "bellhop sessions --json": "bellhop-sessions.json",
  "hooklinesinker sessions --json": "hls-sessions.json",
  "hooklinesinker doctor --json": "hls-doctor.json",
  "callboard admin conversations --json": "cb-conversations.json",
  "rl usage windows --json": "rl-windows.json",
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
  if (key.startsWith("rl usage --since")) return ok(fixtureText("rl-usage.json"));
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
    runners: { bellhop: runner, hooklinesinker: runner, callboard: runner, ringleader: runner },
    peerAddress: () => "127.0.0.1",
    now: () => {
      if (clockBroken) throw new Error("clock broke");
      return t;
    },
    webRoot: null,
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
    expect(body.group.ok).toBe(true);
    if (!body.group.ok || !body.clock?.ok) throw new Error("expected ok parts");
    expect(body.group.data).toMatchObject({
      id: "example-id-0009",
      name: "crew",
      members: ["alpha", "beta", "gamma", "delta"],
    });
    expect(body.group.data.messages).toHaveLength(30);
    expect(body.clock.data.map((w) => w.steward)).toEqual(["gamma", "beta", "alpha"]);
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
    if (!first.group.ok) throw new Error("expected ok group");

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
    expect(body.group.ok && body.group.data.messages).toEqual(first.group.data.messages);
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
    if (!body.clock?.ok) throw new Error("expected ok clock");
    expect(calls.filter((c) => /^callboard admin history example-id-000[78] /.test(c))).toEqual([
      "callboard admin history example-id-0007 --limit 30 --json --messages-only",
      "callboard admin history example-id-0008 --limit 30 --json --messages-only",
    ]);
    expect(body.clock.data.map((w) => [w.steward, w.body])).toEqual([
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
    if (!body.clock?.ok) throw new Error("expected ok clock");
    expect(body.clock.warnings).toEqual([
      "callboard history for beta unavailable: callboard: locked",
    ]);
    expect(body.clock.data.map((w) => w.steward)).toEqual(["gamma", "alpha"]);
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
    expect(body.clock?.ok).toBe(true);
  });

  test("without a clock handle the clock is null and bellhop is not run", async () => {
    const noClock = parseConfig(
      `allowed_logins = ["${LOGIN}"]\n[recent]\ngroup = "crew"\n`,
      homeDir,
    );
    const { json, calls } = setup(noClock);
    const body = await json<RecentResponse>("/api/recent");
    expect(body.clock).toBeNull();
    expect(body.group.ok).toBe(true);
    expect(calls.filter((c) => c.startsWith("bellhop"))).toEqual([]);
  });
});

describe("/api/usage", () => {
  test("serves totals and quotas", async () => {
    const { json, calls } = setup();
    const body = await json<UsageResponse>("/api/usage");
    if (!body.totals.ok || !body.quotas.ok) throw new Error("expected ok parts");
    expect(body.totals.data).toMatchObject({ since: "2026-12-04", days: 7, homes: [] });
    expect(body.totals.data.perDay).toHaveLength(7);
    expect(body.quotas.data.map((q) => q.harness)).toEqual(["claude", "codex"]);
    expect(calls).toEqual([
      "rl usage --since 2026-12-04 --by source --json",
      "rl usage windows --json",
    ]);
  });
});

describe("/api/usage isolation", () => {
  test("a failing rl usage fails totals while quotas stay ok", async () => {
    const { json, overrides } = setup();
    overrides.set("rl usage --since", () => fail("rl: scan failed"));
    const body = await json<UsageResponse>("/api/usage");
    expect(body.totals).toMatchObject({
      ok: false,
      error: { source: "ringleader", message: "rl: scan failed" },
    });
    expect(body.quotas.ok).toBe(true);
  });

  test("a failing extra home run fails totals naming its command", async () => {
    const withHome = parseConfig(
      `allowed_logins = ["${LOGIN}"]\n[recent]\ngroup = "crew"\n[[usage.homes]]\nharness = "codex"\ndir = "/opt/example/codex-work"\n`,
      homeDir,
    );
    const { json, overrides } = setup(withHome);
    overrides.set("rl usage --since 2026-12-04 --source codex", () => fail("rl: no such home"));
    const body = await json<UsageResponse>("/api/usage");
    expect(body.totals).toMatchObject({
      ok: false,
      error: {
        command: "rl usage --since 2026-12-04 --source codex --by source --json",
        message: "rl: no such home",
      },
    });
    expect(body.quotas.ok).toBe(true);
  });

  test("a failing rl usage windows fails quotas while totals stay ok", async () => {
    const { json, overrides } = setup();
    overrides.set("rl usage windows", () => fail("rl: windows unavailable"));
    const body = await json<UsageResponse>("/api/usage");
    expect(body.quotas).toMatchObject({
      ok: false,
      error: { source: "ringleader", message: "rl: windows unavailable" },
    });
    expect(body.totals.ok).toBe(true);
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
      seen.push(body.group.ok && body.group.data.messages.map((m) => m.body));
      advance(30_000);
    }
    expect(seen).toEqual([["text-301"], ["text-302"], ["text-303"]]);
  });

  test("polling /api/usage every five minutes shows each new rl total on the next poll", async () => {
    const { json, overrides, advance } = setup();
    const seen = [];
    for (const tokens of [100, 200, 300]) {
      overrides.set("rl usage --since", () => {
        const usage = JSON.parse(fixtureText("rl-usage.json"));
        return ok(JSON.stringify({ ...usage, total_tokens: tokens }));
      });
      const body = await json<UsageResponse>("/api/usage");
      seen.push(body.totals.ok && body.totals.data.tokens);
      advance(300_000);
    }
    expect(seen).toEqual([100, 200, 300]);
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
