import { describe, expect, test } from "vitest";
import { SourceFailure } from "../../src/server/errors";
import type { Feeds } from "../../src/server/feeds";
import {
  clockLogResponse,
  clockResponse,
  clockTraceResponse,
  fleetResponse,
  recentResponse,
} from "../../src/server/routes";
import type { Feed, Fetched } from "../../src/server/sourced";
import { parseBellhopAgents, parseBellhopSessions } from "../../src/server/sources/bellhop";
import { parseConversations, parseHistory } from "../../src/server/sources/callboard";
import { parseHlsDoctor, parseHlsSessions } from "../../src/server/sources/hooklinesinker";
import {
  parseHealth,
  parseLog,
  parseSelfCheck,
  parseStartCheck,
  parseTrace,
} from "../../src/server/sources/slimemold";
import { fixture } from "./fixture";

const T0 = Date.parse("2026-12-10T22:30:00Z");

const good = <T>(value: T, source: Feed["source"], loadedAt = T0): Fetched<T> => ({
  ok: true,
  value,
  loadedAt,
  staleError: null,
  feed: { source, command: `${source} example` },
});

const unused = (name: string) => () => Promise.reject(new Error(`${name} was not expected`));

function feeds(overrides: Partial<Feeds>): Feeds & { retained: string[][] } {
  const retained: string[][] = [];
  return {
    pulls: unused("pulls"),
    work: unused("work"),
    standards: unused("standards"),
    models: unused("models"),
    agents: unused("agents"),
    bellhopSessions: unused("bellhopSessions"),
    hlsSessions: unused("hlsSessions"),
    hlsDoctor: unused("hlsDoctor"),
    conversations: unused("conversations"),
    history: {
      get: async () => good(parseHistory(fixture("cb-history-group.json")), "callboard"),
      retain: (ids) => {
        retained.push([...ids]);
      },
    },
    usage: unused("usage"),
    limits: unused("limits"),
    clockHealth: unused("clockHealth"),
    clockSelfCheck: unused("clockSelfCheck"),
    startCheck: unused("startCheck"),
    clockStatus: unused("clockStatus"),
    clockLog: unused("clockLog"),
    clockTrace: unused("clockTrace"),
    ...overrides,
    retained,
  };
}

const conversations = parseConversations(fixture("cb-conversations.json"));
const recent = { group: "crew", clockHandle: null };

describe("recentResponse", () => {
  test("keeps the cached histories of exactly the listed conversations", async () => {
    const f = feeds({ conversations: async () => good(conversations, "callboard") });
    await recentResponse(f, recent, () => T0);
    expect(f.retained).toEqual([conversations.records.map((c) => c.id)]);
  });

  test("a failed conversation list leaves the history cache as it is", async () => {
    const f = feeds({
      conversations: async () => ({
        ok: false,
        error: new Error("locked"),
        loadedAt: T0,
        feed: { source: "callboard", command: "callboard example" },
      }),
    });
    const body = await recentResponse(f, recent, () => T0);
    expect(body.group).toMatchObject({ ok: false, error: { message: "locked" } });
    expect(f.retained).toEqual([]);
  });
});

describe("fleetResponse", () => {
  test("serverTime is read once the feeds have answered, so no part is newer than it", async () => {
    let t = T0;
    const loading =
      <T>(value: T, source: Feed["source"]) =>
      async () => {
        t += 1_000;
        return good(value, source, t);
      };
    const f = feeds({
      agents: loading(parseBellhopAgents(fixture("bellhop-agents.json")), "bellhop"),
      bellhopSessions: loading(parseBellhopSessions(fixture("bellhop-sessions.json")), "bellhop"),
      hlsSessions: loading(parseHlsSessions(fixture("hls-sessions.json")), "hooklinesinker"),
      hlsDoctor: loading(parseHlsDoctor(fixture("hls-doctor.json")), "hooklinesinker"),
    });
    const body = await fleetResponse(f, () => t);
    expect(body.serverTime).toBe("2026-12-10T22:30:04.000Z");
    expect(body.health.fetchedAt).toBe("2026-12-10T22:30:04.000Z");
  });
});

const failedWith = <T>(message: string, code?: string): Fetched<T> => {
  const command = "slimemold example";
  const error = new SourceFailure(
    code === undefined
      ? { source: "slimemold", command, message }
      : { source: "slimemold", command, message, code },
    2,
  );
  return { ok: false, error, loadedAt: T0, feed: { source: "slimemold", command } };
};

describe("clockResponse", () => {
  const clockFeeds = (overrides: Partial<Feeds> = {}) =>
    feeds({
      clockHealth: async () => good(parseHealth(fixture("sm-health.json")), "slimemold"),
      clockSelfCheck: async () => good(parseSelfCheck(fixture("sm-selfcheck.json")), "slimemold"),
      startCheck: async () => good(parseStartCheck(fixture("sm-start-check.json")), "slimemold"),
      clockLog: async () => good(parseLog(fixture("sm-log-page1.json")), "slimemold"),
      ...overrides,
    });

  test("serves health, self-check, pause and the first log page", async () => {
    const body = await clockResponse(clockFeeds(), () => T0);
    expect(body.serverTime).toBe("2026-12-10T22:30:00.000Z");
    expect(body.health.ok && body.health.data.jobs).toHaveLength(2);
    expect(body.selfcheck.ok && body.selfcheck.data.checks).toHaveLength(4);
    expect(body.pause.ok && body.pause.data.decision).toBe("allowed");
    expect(body.log.ok && body.log.data.nextBefore).toBe("event:1215");
  });

  test("health carries the leftover-session inventory beside the jobs", async () => {
    const body = await clockResponse(
      clockFeeds({
        clockHealth: async () =>
          good(parseHealth(fixture("hand-sm-health-leftovers-partial.json")), "slimemold"),
      }),
      () => T0,
    );
    expect(body.health.ok && body.health.data.leftoverSessions).toMatchObject({
      state: "reported",
      status: "partial",
      findings: [{ id: "example-id-0003", launchId: "text-0005" }],
    });
  });

  test("a failing health command fails only the health part", async () => {
    const body = await clockResponse(
      clockFeeds({ clockHealth: async () => failedWith("store_unreadable: text-0011") }),
      () => T0,
    );
    expect(body.health).toMatchObject({ ok: false, error: { source: "slimemold" } });
    expect([body.selfcheck.ok, body.pause.ok, body.log.ok]).toEqual([true, true, true]);
  });
});

describe("clockLogResponse", () => {
  test("reads the page before the given cursor", async () => {
    const asked: (string | null)[] = [];
    const f = feeds({
      clockLog: async (before) => {
        asked.push(before);
        return good(parseLog(fixture("sm-log-page2.json")), "slimemold");
      },
    });
    const body = await clockLogResponse(f, "event:1215", () => T0);
    expect(asked).toEqual(["event:1215"]);
    expect(body.log.ok && body.log.data.nextBefore).toBe("event:1015");
  });

  test("an invalid cursor is an error part carrying its code", async () => {
    const f = feeds({
      clockLog: async () => failedWith("invalid_cursor: text-0011", "invalid_cursor"),
    });
    const body = await clockLogResponse(f, "event:1", () => T0);
    expect(body.log).toMatchObject({ ok: false, error: { code: "invalid_cursor" } });
  });
});

describe("clockTraceResponse", () => {
  test("serves the trace of an allowed trigger", async () => {
    const f = feeds({
      clockTrace: async () => good(parseTrace(fixture("sm-trace-nudge.json")), "slimemold"),
    });
    const body = await clockTraceResponse(f, "nudge:gamma__1797061787-59870b4a", () => T0);
    expect(body?.trace.ok && body.trace.data.trigger.id).toBe("nudge:gamma__1797061787-59870b4a");
  });

  test("a trigger the feeds refuse is not found", async () => {
    const f = feeds({ clockTrace: async () => null });
    expect(await clockTraceResponse(f, "example-id-0001", () => T0)).toBeNull();
  });

  test("a trigger the CLI does not know is not found", async () => {
    const f = feeds({
      clockTrace: async () => failedWith("trigger_not_found: text-0012", "trigger_not_found"),
    });
    expect(await clockTraceResponse(f, "example-id-0001", () => T0)).toBeNull();
  });

  test("any other trace failure is an error part", async () => {
    const f = feeds({
      clockTrace: async () => failedWith("store_unreadable: text-0016", "store_unreadable"),
    });
    const body = await clockTraceResponse(f, "example-id-0001", () => T0);
    expect(body?.trace).toMatchObject({ ok: false, error: { code: "store_unreadable" } });
  });
});
