import { describe, expect, test } from "vitest";
import type { Feeds } from "../../src/server/feeds";
import { fleetResponse, recentResponse } from "../../src/server/routes";
import type { Feed, Fetched } from "../../src/server/sourced";
import { parseBellhopAgents, parseBellhopSessions } from "../../src/server/sources/bellhop";
import { parseConversations, parseHistory } from "../../src/server/sources/callboard";
import { parseHlsDoctor, parseHlsSessions } from "../../src/server/sources/hooklinesinker";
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
    windows: unused("windows"),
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
