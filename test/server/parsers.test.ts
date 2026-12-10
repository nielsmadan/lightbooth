import { describe, expect, test } from "vitest";
import { parseBellhopAgents, parseBellhopSessions } from "../../src/server/sources/bellhop";
import { parseConversations, parseHistory } from "../../src/server/sources/callboard";
import { parseHlsDoctor, parseHlsSessions } from "../../src/server/sources/hooklinesinker";
import { parseUsage, parseWindows } from "../../src/server/sources/ringleader";
import { fixture } from "./fixture";

describe("bellhop", () => {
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

  test("hand-written error payload rejects with its message", () => {
    expect(() => parseBellhopAgents(fixture("hand-bellhop-error.json"))).toThrow("text-9004");
  });

  test("an unsupported schema_version rejects", () => {
    expect(() => parseBellhopAgents({ schema_version: 2, warnings: [], agents: [] })).toThrow(
      "unsupported bellhop schema_version: 2",
    );
  });
});

describe("hooklinesinker", () => {
  test("sessions fixture flattens each record", () => {
    const parsed = parseHlsSessions(fixture("hls-sessions.json"));
    expect(parsed.warnings).toEqual([]);
    expect(parsed.records).toHaveLength(8);
    expect(parsed.records[0]).toEqual({
      id: "sess-0004",
      harness: "claude",
      event: "Stop",
      phase: "idle",
      running: true,
      observedAt: "2026-12-10T22:14:41Z",
      title: "text-0004",
      model: null,
      effort: "text-0014",
      startedAt: "2026-12-10T19:25:12Z",
      repo: "text-0020",
      branch: "text-0019",
      turns: 18,
      subagents: 0,
    });
  });

  test("hand-written sessions: protocol 2 and invalid records skipped, sparse record nulled, problems carried", () => {
    const parsed = parseHlsSessions(fixture("hand-hls-sessions.json"));
    expect(parsed.records).toEqual([
      {
        id: "sess-9003",
        harness: "codex",
        event: null,
        phase: "idle",
        running: null,
        observedAt: "2026-12-10T11:00:00Z",
        title: null,
        model: null,
        effort: null,
        startedAt: null,
        repo: null,
        branch: null,
        turns: null,
        subagents: null,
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

  test("doctor fixture parses every check", () => {
    const parsed = parseHlsDoctor(fixture("hls-doctor.json"));
    expect(parsed.records).toHaveLength(9);
    expect(parsed.records.filter((c) => !c.ok).map((c) => c.name)).toEqual(["hook_status"]);
  });
});

describe("callboard", () => {
  test("conversations fixture includes the group", () => {
    const parsed = parseConversations(fixture("cb-conversations.json"));
    expect(parsed.records).toHaveLength(23);
    const group = parsed.records.find((c) => c.kind === "group");
    expect(group).toMatchObject({
      name: "crew",
      members: ["alpha", "beta", "gamma", "delta"],
      archived: false,
      last: { seq: 249, sender: "alpha", createdAt: "2026-12-10T22:02:24Z" },
    });
  });

  test("history fixture parses messages ascending", () => {
    const parsed = parseHistory(fixture("cb-history-group.json"));
    expect(parsed.records).toHaveLength(30);
    expect(parsed.records[0]).toEqual({
      id: "cb_example_0024",
      seq: 185,
      sender: "beta",
      body: "text-0074",
      createdAt: "2026-12-10T20:10:15Z",
      parentId: "cb_example_0025",
      truncated: false,
    });
    const seqs = parsed.records.map((m) => m.seq);
    expect(seqs).toEqual([...seqs].sort((a, b) => a - b));
  });

  test("clock history alternates clock and steward", () => {
    const parsed = parseHistory(fixture("cb-history-clock.json"));
    expect(parsed.records.at(-1)?.sender).toBe("example-clock");
  });
});

describe("ringleader", () => {
  test("usage fixture keeps per-day totals and rows, cost absent as null", () => {
    const { usage, warnings } = parseUsage(fixture("rl-usage.json"));
    expect(warnings).toEqual([]);
    expect(usage.since).toBe("2026-12-04");
    expect(usage.costPartial).toBe(true);
    expect(Object.keys(usage.perDay)).toHaveLength(7);
    expect(usage.rows.find((r) => r.key === "codex")).toEqual({
      key: "codex",
      tokens: 4085877,
      cost: null,
      costPartial: false,
    });
    expect(usage.rows.find((r) => r.key === "claude")?.cost).toBe(281.98);
  });

  test("an unsupported usage version rejects", () => {
    expect(() =>
      parseUsage({
        version: 2,
        kind: "usage_local",
        since: null,
        total_tokens: 0,
        total_cost: null,
        per_day: {},
        rows: [],
      }),
    ).toThrow("unsupported ringleader version: 2");
  });

  test("a provider that is not an object is skipped with a warning, others kept", () => {
    const parsed = parseWindows({
      claude: null,
      codex: {
        weekly: {
          used_percent: 1,
          window_minutes: 10080,
          resets_at: "2026-12-10T00:00:00Z",
          plan_type: null,
          as_of: "2026-12-10T00:00:00Z",
        },
      },
    });
    expect(parsed.records.map((w) => w.provider)).toEqual(["codex"]);
    expect(parsed.warnings).toEqual(["1 ringleader providers skipped"]);
  });

  test("windows fixture yields one window per provider, skipping expired keys", () => {
    const parsed = parseWindows(fixture("rl-windows.json"));
    expect(parsed.records.map((w) => `${w.provider}/${w.window}`).sort()).toEqual([
      "claude/weekly",
      "codex/weekly",
    ]);
    expect(parsed.records.find((w) => w.provider === "codex")).toEqual({
      provider: "codex",
      window: "weekly",
      usedPercent: 46,
      windowMinutes: 10080,
      resetsAt: "2026-12-12T12:30:17+00:00",
      asOf: "2026-12-10T22:21:29.424Z",
      planType: "pro",
    });
  });
});
