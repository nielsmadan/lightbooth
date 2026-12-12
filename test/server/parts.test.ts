import { describe, expect, test } from "vitest";
import { SourceFailure } from "../../src/server/errors";
import {
  clockHealthPart,
  clockWakesPart,
  type GetHistory,
  groupPart,
  logPart,
  pausePart,
  selfCheckPart,
  tracePart,
  triggersPart,
} from "../../src/server/parts";
import type { Feed, Fetched } from "../../src/server/sourced";
import { parseBellhopAgents } from "../../src/server/sources/bellhop";
import {
  type Conversation,
  type History,
  parseConversations,
  parseHistory,
} from "../../src/server/sources/callboard";
import type { Parsed } from "../../src/server/sources/common";
import {
  parseHealth,
  parseLog,
  parseSelfCheck,
  parseStartCheck,
  parseStatus,
  parseTrace,
} from "../../src/server/sources/slimemold";
import { fixture } from "./fixture";

const T0 = Date.parse("2026-12-10T22:30:00Z");
const CONVERSATIONS: Feed = {
  source: "callboard",
  command: "callboard admin conversations --json",
};

const good = <T>(value: T, feed: Feed): Fetched<T> => ({
  ok: true,
  value,
  loadedAt: T0,
  staleError: null,
  feed,
});

const failed = <T>(message: string, feed: Feed): Fetched<T> => ({
  ok: false,
  error: new Error(message),
  loadedAt: T0,
  feed,
});

const conversations = parseConversations(fixture("cb-conversations.json"));
const agents = good(parseBellhopAgents(fixture("bellhop-agents.json")), {
  source: "bellhop",
  command: "bellhop agents --json",
});
const groupHistory = parseHistory(fixture("cb-history-group.json"));

function histories(byId: Record<string, Fetched<History>>) {
  const asked: string[] = [];
  const get: GetHistory = async (id, seq) => {
    asked.push(`${id}@${seq}`);
    return byId[id] ?? failed(`no history for ${id}`, historyFeed(id));
  };
  return { get, asked };
}

const historyFeed = (id: string): Feed => ({ source: "callboard", command: `history ${id}` });

const withConversations = (edit: (c: Conversation) => Conversation): Parsed<Conversation> => ({
  ...conversations,
  records: conversations.records.map(edit),
});

describe("groupPart", () => {
  test("reads the group's history at its last seq and maps the messages", async () => {
    const h = histories({ "example-id-0009": good(groupHistory, historyFeed("example-id-0009")) });
    const part = await groupPart(good(conversations, CONVERSATIONS), "crew", h.get);
    expect(h.asked).toEqual(["example-id-0009@249"]);
    if (!part.ok) throw new Error("expected ok group");
    expect(part.data).toMatchObject({ id: "example-id-0009", name: "crew" });
    expect(part.data.messages).toHaveLength(30);
  });

  test("a group without messages is empty and reads no history", async () => {
    const h = histories({});
    const empty = withConversations((c) => (c.id === "example-id-0009" ? { ...c, last: null } : c));
    const part = await groupPart(good(empty, CONVERSATIONS), "crew", h.get);
    expect(part.ok && part.data.messages).toEqual([]);
    expect(h.asked).toEqual([]);
  });

  test("a failing group history fails the part", async () => {
    const h = histories({});
    const part = await groupPart(good(conversations, CONVERSATIONS), "crew", h.get);
    expect(part).toMatchObject({
      ok: false,
      error: { command: "history example-id-0009", message: "no history for example-id-0009" },
    });
  });

  test("failing conversations fail the part without reading history", async () => {
    const h = histories({});
    const part = await groupPart(failed("locked", CONVERSATIONS), "crew", h.get);
    expect(part).toMatchObject({ ok: false, error: { message: "locked" } });
    expect(h.asked).toEqual([]);
  });

  test("an unknown group name is an error on the conversations command", async () => {
    const part = await groupPart(good(conversations, CONVERSATIONS), "other", histories({}).get);
    expect(part).toMatchObject({
      ok: false,
      error: { command: CONVERSATIONS.command, message: "group not found: other" },
    });
  });
});

describe("clockWakesPart", () => {
  test("takes wakes from each clock DM's last message, newest first", async () => {
    const h = histories({});
    const part = await clockWakesPart(
      good(conversations, CONVERSATIONS),
      agents,
      "example-clock",
      h.get,
    );
    expect(part.ok && part.data.map((w) => w.steward)).toEqual(["gamma", "beta", "alpha"]);
    expect(h.asked).toEqual([]);
  });

  test("a DM the steward answered last reads its history; a failure names the steward", async () => {
    const replied = withConversations((c) =>
      c.id === "example-id-0007" && c.last ? { ...c, last: { ...c.last, sender: "beta" } } : c,
    );
    const h = histories({});
    const part = await clockWakesPart(good(replied, CONVERSATIONS), agents, "example-clock", h.get);
    expect(h.asked).toEqual(["example-id-0007@255"]);
    expect(part).toMatchObject({
      ok: true,
      warnings: ["callboard history for beta unavailable: no history for example-id-0007"],
    });
    expect(part.ok && part.data.map((w) => w.steward)).toEqual(["gamma", "alpha"]);
  });

  test("failing bellhop agents fail the part", async () => {
    const part = await clockWakesPart(
      good(conversations, CONVERSATIONS),
      failed("daemon down", { source: "bellhop", command: "bellhop agents --json" }),
      "example-clock",
      histories({}).get,
    );
    expect(part).toMatchObject({ ok: false, error: { source: "bellhop", message: "daemon down" } });
  });
});

describe("clock parts", () => {
  const feed = (command: string): Feed => ({ source: "slimemold", command });

  test("health keeps every job and the document's warnings", () => {
    const part = clockHealthPart(
      good(parseHealth(fixture("sm-health-warning.json")), feed("slimemold health --json")),
    );
    expect(part).toMatchObject({ ok: true, warnings: ["text-0007"], stale: null });
    expect(part.ok && part.data).toMatchObject({ version: "0.2.0", commit: null });
    expect(part.ok && part.data.jobs.map((j) => [j.name, j.healthy])).toEqual([
      ["clock-tick", true],
      ["clock-nudge", true],
    ]);
  });

  test("a coded failure becomes an error part that keeps the code", () => {
    const command = "slimemold health --json";
    const error = new SourceFailure(
      {
        source: "slimemold",
        command,
        message: "store_unreadable: text-0011",
        code: "store_unreadable",
      },
      2,
    );
    const part = clockHealthPart({ ok: false, error, loadedAt: T0, feed: feed(command) });
    expect(part).toEqual({
      ok: false,
      error: {
        source: "slimemold",
        command,
        message: "store_unreadable: text-0011",
        code: "store_unreadable",
      },
      fetchedAt: "2026-12-10T22:30:00.000Z",
      warnings: [],
    });
  });

  test("self-check lists each check and whether it passed", () => {
    const part = selfCheckPart(
      good(parseSelfCheck(fixture("sm-selfcheck-failing.json")), feed("slimemold selfcheck")),
    );
    expect(part.ok && part.data.checks.map((c) => [c.name, c.pass])).toEqual([
      ["binary_starts", true],
      ["config_parses", false],
      ["store_opens", true],
      ["jobs_loaded", false],
    ]);
  });

  test("pause carries the decision and its reason", () => {
    const part = pausePart(
      good(parseStartCheck(fixture("hand-sm-start-unavailable.json")), feed("start-check")),
    );
    expect(part.ok && part.data).toEqual({ decision: "unavailable", reason: "text-9102" });
  });

  test("a log page keeps its entries, cursor and warnings", () => {
    const page = { ...parseLog(fixture("sm-log-first.json")), warnings: ["text-9201"] };
    const part = logPart(good(page, feed("slimemold log")));
    expect(part).toMatchObject({ ok: true, warnings: ["text-9201"] });
    expect(part.ok && part.data.nextBefore).toBe("event:9");
    expect(part.ok && part.data.entries.map((e) => e.action)).toEqual([
      "run-finish",
      "tick",
      "run-start",
    ]);
  });

  test("triggers are sorted newest first and agents keep their null phase", () => {
    const part = triggersPart(good(parseStatus(fixture("sm-status.json")), feed("status")));
    if (!part.ok) throw new Error("expected ok triggers");
    expect(part.warnings).toEqual(["text-0001"]);
    expect(part.data.agents.map((a) => [a.agent, a.phase])).toEqual([
      ["alpha", null],
      ["beta", null],
      ["gamma", null],
    ]);
    expect(part.data.triggers.slice(-4).map((t) => [t.id, t.at])).toEqual([
      ["slot:gamma__20261211-1915", 1797012938],
      ["slot:beta__20261211-1915", 1797012937],
      ["slot:alpha__20261211-1915", 1797012935],
      ["slot:gamma__20261211-1836", 1797010620],
    ]);
  });

  test("a trace keeps null links apart from empty ones", () => {
    const slot = tracePart(good(parseTrace(fixture("sm-trace-slot.json")), feed("trace")));
    const nudge = tracePart(good(parseTrace(fixture("sm-trace-nudge.json")), feed("trace")));
    expect(slot).toMatchObject({ ok: true, warnings: ["text-0003"] });
    expect(slot.ok && slot.data.links.bellhopMessageIds).toBeNull();
    expect(nudge.ok && nudge.data.links.bellhopMessageIds).toEqual([]);
    expect(slot.ok && slot.data.actions[4]).toMatchObject({
      action: "restart",
      outcome: "fired",
      sessionId: "sess-0001",
    });
  });
});
