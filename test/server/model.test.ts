import { describe, expect, test } from "vitest";
import {
  clockCandidates,
  findGroup,
  type HomeUsage,
  joinOtherSessions,
  joinStewards,
  joinUsage,
  sortHealth,
  sortQuotas,
  sortWakes,
  toChatMessages,
  wakeFromHistory,
} from "../../src/server/model";
import {
  type BellhopSession,
  parseBellhopAgents,
  parseBellhopSessions,
} from "../../src/server/sources/bellhop";
import {
  type Conversation,
  parseConversations,
  parseHistory,
} from "../../src/server/sources/callboard";
import { parseHlsDoctor, parseHlsSessions } from "../../src/server/sources/hooklinesinker";
import { parseUsage, parseWindows } from "../../src/server/sources/ringleader";
import { fixture } from "./fixture";

const agents = parseBellhopAgents(fixture("bellhop-agents.json")).records;
const handAgents = parseBellhopAgents(fixture("hand-bellhop-agents.json")).records;
const bellhopSessions = parseBellhopSessions(fixture("bellhop-sessions.json")).records;
const hlsSessions = parseHlsSessions(fixture("hls-sessions.json")).records;
const conversations = parseConversations(fixture("cb-conversations.json")).records;

describe("stewards", () => {
  test("one view per agent, sorted by name, with the hls session and bellhop reachability", () => {
    const stewards = joinStewards(agents, hlsSessions, bellhopSessions);
    expect(stewards.map((s) => s.name)).toEqual(["alpha", "beta", "gamma"]);
    const gamma = stewards[2];
    expect(gamma).toMatchObject({
      harness: "pi",
      configured: true,
      bindingState: "live",
      cause: "text-0003",
      sessionId: "sess-0003",
      reachable: true,
      pending: 0,
    });
    expect(gamma?.session).toMatchObject({ id: "sess-0003", harness: "pi", phase: "working" });
  });

  test("an unsorted agent list comes out sorted by name", () => {
    expect(joinStewards(handAgents, null, null).map((s) => s.name)).toEqual(
      joinStewards(handAgents, null, null)
        .map((s) => s.name)
        .toSorted((a, b) => a.localeCompare(b)),
    );
    expect(handAgents.map((a) => a.agent)).not.toEqual(
      joinStewards(handAgents, null, null).map((s) => s.name),
    );
  });

  test("hls fields map onto the session view", () => {
    const [alpha] = joinStewards(agents, hlsSessions, bellhopSessions);
    expect(alpha?.session).toEqual({
      id: "sess-0001",
      harness: "codex",
      title: "text-0008",
      phase: "idle",
      lastEvent: "Stop",
      observedAt: "2026-12-10T22:28:27Z",
      startedAt: "2026-12-10T22:27:47Z",
      model: "text-0023",
      effort: null,
      turns: 1,
      subagents: 0,
      repo: null,
      branch: null,
    });
  });

  test("hls nested fields flatten onto the session view (hand-written session)", () => {
    const [session] = joinOtherSessions(
      [
        {
          protocol: 1,
          agent: "claude",
          event: "Stop",
          phase: "idle",
          running: true,
          observedAt: "2026-12-10T22:00:00Z",
          session: { id: "sess-9200", title: "text-9200", model: "text-9201", effort: "text-9202" },
          process: { startedAt: "2026-12-10T21:00:00Z" },
          git: { repo: "text-9203", branch: "text-9204" },
          activity: { turns: 3, subagents: 1 },
        },
      ],
      null,
      null,
    );
    expect(session).toEqual({
      id: "sess-9200",
      harness: "claude",
      title: "text-9200",
      phase: "idle",
      lastEvent: "Stop",
      observedAt: "2026-12-10T22:00:00Z",
      startedAt: "2026-12-10T21:00:00Z",
      model: "text-9201",
      effort: "text-9202",
      turns: 3,
      subagents: 1,
      repo: "text-9203",
      branch: "text-9204",
    });
  });

  test("binding null leaves every binding field null (hand-written agent)", () => {
    const delta = joinStewards(handAgents, hlsSessions, bellhopSessions).find(
      (s) => s.name === "delta",
    );
    expect(delta).toEqual({
      name: "delta",
      harness: null,
      configured: false,
      bindingState: null,
      cause: null,
      detail: null,
      sessionId: null,
      session: null,
      reachable: null,
      pending: null,
    });
  });

  test("falls back to the bellhop session when hls is unavailable", () => {
    const [alpha] = joinStewards(agents, null, bellhopSessions);
    expect(alpha?.session).toEqual({
      id: "sess-0001",
      harness: "codex",
      title: "text-0008",
      phase: "idle",
      lastEvent: null,
      observedAt: "2026-12-10T22:28:27Z",
      startedAt: null,
      model: null,
      effort: null,
      turns: null,
      subagents: null,
      repo: null,
      branch: null,
    });
    expect(alpha?.reachable).toBe(true);
  });

  test("a steward bound to a session no source knows is unbound (hand-written agent)", () => {
    const alpha = joinStewards(handAgents, hlsSessions, bellhopSessions).find(
      (s) => s.name === "alpha",
    );
    expect(alpha).toMatchObject({ sessionId: "sess-9001", session: null, reachable: null });
  });
});

describe("other sessions", () => {
  const bellhopOnly: BellhopSession = {
    sessionId: "sess-9100",
    harness: "claude",
    title: null,
    phase: "idle",
    observedAt: "2026-12-10T22:28:30Z",
    agent: null,
    reachable: true,
    pending: 0,
  };

  test("excludes steward sessions, adds bellhop-only sessions, newest first", () => {
    const others = joinOtherSessions(hlsSessions, agents, [...bellhopSessions, bellhopOnly]);
    expect(others.map((s) => s.id)).toEqual([
      "sess-0008",
      "sess-0007",
      "sess-9100",
      "sess-0006",
      "sess-0005",
      "sess-0004",
    ]);
    expect(others.find((s) => s.id === "sess-9100")).toMatchObject({
      harness: "claude",
      lastEvent: null,
    });
  });

  test("without bellhop agents nothing is excluded", () => {
    expect(joinOtherSessions(hlsSessions, null, null)).toHaveLength(hlsSessions.length);
  });
});

test("health lists failing checks first, then by name", () => {
  const health = sortHealth(parseHlsDoctor(fixture("hls-doctor.json")).records);
  expect(health.map((h) => h.name)).toEqual([
    "hook_status",
    "active_version_target",
    "consumer_parse_problems",
    "dead_records",
    "ingest_problems",
    "last_sink_error",
    "permissions",
    "status_parse_problems",
    "version",
  ]);
  expect(health[0]?.ok).toBe(false);
});

describe("group and clock", () => {
  test("finds the group conversation by name", () => {
    expect(findGroup(conversations, "crew")?.id).toBe("example-id-0009");
    expect(findGroup(conversations, "example-missing")).toBeNull();
  });

  test("prefers an unarchived group over an archived one of the same name", () => {
    const group = (id: string, archived: boolean): Conversation => ({
      id,
      kind: "group",
      name: "crew",
      members: ["alpha", "beta"],
      archived,
      last: null,
    });
    const archived = group("example-id-9002", true);
    const active = group("example-id-9003", false);
    expect(findGroup([archived, active], "crew")?.id).toBe("example-id-9003");
    expect(findGroup([archived], "crew")?.id).toBe("example-id-9002");
  });

  test("each clock DM with a known steward yields a wake from last when the clock sent it", () => {
    const candidates = clockCandidates(conversations, "example-clock", ["alpha", "beta", "gamma"]);
    expect(candidates).toEqual([
      {
        kind: "wake",
        steward: "gamma",
        wake: {
          steward: "gamma",
          messageId: "cb_example_0006",
          at: "2026-12-10T22:19:46Z",
          body: "text-0055",
        },
      },
      {
        kind: "wake",
        steward: "beta",
        wake: {
          steward: "beta",
          messageId: "cb_example_0007",
          at: "2026-12-10T22:19:45Z",
          body: "text-0056",
        },
      },
      {
        kind: "wake",
        steward: "alpha",
        wake: {
          steward: "alpha",
          messageId: "cb_example_0008",
          at: "2026-12-10T22:19:44Z",
          body: "text-0057",
        },
      },
    ]);
  });

  test("DMs with an unknown member or a third member are ignored", () => {
    expect(clockCandidates(conversations, "example-clock", ["beta"]).map((s) => s.steward)).toEqual(
      ["beta"],
    );
    const crowded: Conversation = {
      id: "example-id-9001",
      kind: "dm",
      name: null,
      members: ["example-clock", "alpha", "beta"],
      archived: false,
      last: null,
    };
    expect(clockCandidates([crowded], "example-clock", ["alpha", "beta"])).toEqual([]);
  });

  test("when the steward replied last, the wake comes from history (hand-written DM)", () => {
    const replied: Conversation = {
      id: "example-id-0006",
      kind: "dm",
      name: null,
      members: ["gamma", "example-clock"],
      archived: false,
      last: {
        seq: 257,
        id: "cb_example_9001",
        sender: "gamma",
        createdAt: "2026-12-10T22:20:30Z",
        preview: "text-9001",
      },
    };
    expect(clockCandidates([replied], "example-clock", ["gamma"])).toEqual([
      { kind: "history", steward: "gamma", conversationId: "example-id-0006", seq: 257 },
    ]);
    const history = parseHistory(fixture("cb-history-clock.json")).records;
    expect(wakeFromHistory("gamma", history, "example-clock")).toEqual({
      steward: "gamma",
      messageId: "cb_example_0006",
      at: "2026-12-10T22:19:46Z",
      body: "text-0116",
    });
    expect(wakeFromHistory("gamma", history, "example-handle-0001")).toBeNull();
  });

  test("wakes sort newest first", () => {
    const wake = (steward: string, at: string) => ({ steward, messageId: "m", at, body: "b" });
    expect(
      sortWakes([
        wake("alpha", "2026-12-09T10:00:00Z"),
        wake("beta", "2026-12-10T10:00:00Z"),
        wake("gamma", "2026-12-08T10:00:00Z"),
      ]).map((w) => w.steward),
    ).toEqual(["beta", "alpha", "gamma"]);
  });
});

describe("usage", () => {
  const now = Date.parse("2026-12-10T15:00:00Z");
  const defaultRun: HomeUsage = {
    home: null,
    usage: parseUsage(fixture("rl-usage.json")).usage,
  };
  const homeRun: HomeUsage = {
    home: { harness: "claude", dir: "~/example/claude" },
    usage: {
      since: "2026-12-04",
      totalTokens: 1000,
      totalCost: 2,
      costPartial: false,
      perDay: { "2026-12-10": 600, "2026-12-08": 400 },
      rows: [{ key: "claude", tokens: 1000, cost: 2, costPartial: false }],
    },
  };

  test("sums runs by day and fills missing days with zero, ascending", () => {
    const totals = joinUsage([defaultRun, homeRun], { now, days: 9 });
    expect(totals.since).toBe("2026-12-02");
    expect(totals.perDay).toEqual([
      { day: "2026-12-02", tokens: 0 },
      { day: "2026-12-03", tokens: 0 },
      { day: "2026-12-04", tokens: 52088018 },
      { day: "2026-12-05", tokens: 60140731 },
      { day: "2026-12-06", tokens: 96987476 },
      { day: "2026-12-07", tokens: 23737293 },
      { day: "2026-12-08", tokens: 2312999 + 400 },
      { day: "2026-12-09", tokens: 17482492 },
      { day: "2026-12-10", tokens: 386508966 + 600 },
    ]);
    expect(totals.tokens).toBe(639257975 + 1000);
    expect(totals.homes).toEqual([{ harness: "claude", dir: "~/example/claude" }]);
  });

  test("sums rows by harness and marks a harness without cost as partial", () => {
    const totals = joinUsage([defaultRun, homeRun], { now, days: 7 });
    expect(totals.perHarness[0]).toEqual({
      harness: "claude",
      tokens: 383409258 + 1000,
      cost: 281.98 + 2,
      costPartial: false,
    });
    expect(totals.perHarness.find((h) => h.harness === "codex")).toEqual({
      harness: "codex",
      tokens: 4085877,
      cost: null,
      costPartial: true,
    });
    expect(totals.cost).toBeCloseTo(615.44);
  });

  test("one row without cost makes the total partial", () => {
    const run = (rows: HomeUsage["usage"]["rows"]): HomeUsage => ({
      ...homeRun,
      usage: { ...homeRun.usage, rows },
    });
    const priced = { key: "claude", tokens: 10, cost: 1, costPartial: false };
    const unpriced = { key: "codex", tokens: 5, cost: null, costPartial: false };
    const options = { now, days: 7 };
    expect(joinUsage([run([priced, unpriced])], options).costPartial).toBe(true);
    expect(joinUsage([run([priced])], options).costPartial).toBe(false);
  });
});

describe("quotas", () => {
  const windows = parseWindows(fixture("rl-windows.json")).records;

  test("sort by harness then window", () => {
    const extra = { ...windows[0], harness: "codex", window: "daily" } as (typeof windows)[number];
    expect(sortQuotas([...windows, extra]).map((w) => `${w.harness}/${w.window}`)).toEqual([
      "claude/weekly",
      "codex/daily",
      "codex/weekly",
    ]);
  });

  test("a window carries its harness and limits", () => {
    expect(sortQuotas(windows).find((w) => w.harness === "codex")).toEqual({
      harness: "codex",
      window: "weekly",
      usedPercent: 46,
      windowMinutes: 10080,
      resetsAt: "2026-12-12T12:30:17+00:00",
      asOf: "2026-12-10T22:21:29.424Z",
      planType: "pro",
    });
  });
});

test("callboard messages map to chat messages", () => {
  const [first] = toChatMessages(parseHistory(fixture("cb-history-group.json")).records);
  expect(first).toEqual({
    id: "cb_example_0024",
    seq: 185,
    sender: "beta",
    body: "text-0074",
    createdAt: "2026-12-10T20:10:15Z",
    parentId: "cb_example_0025",
    bodyTruncated: false,
  });
});
