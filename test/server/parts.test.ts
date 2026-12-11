import { describe, expect, test } from "vitest";
import { clockPart, type GetHistory, groupPart } from "../../src/server/parts";
import type { Feed, Fetched } from "../../src/server/sourced";
import { parseBellhopAgents } from "../../src/server/sources/bellhop";
import {
  type Conversation,
  type History,
  parseConversations,
  parseHistory,
} from "../../src/server/sources/callboard";
import type { Parsed } from "../../src/server/sources/common";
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

describe("clockPart", () => {
  test("takes wakes from each clock DM's last message, newest first", async () => {
    const h = histories({});
    const part = await clockPart(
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
    const part = await clockPart(good(replied, CONVERSATIONS), agents, "example-clock", h.get);
    expect(h.asked).toEqual(["example-id-0007@255"]);
    expect(part).toMatchObject({
      ok: true,
      warnings: ["callboard history for beta unavailable: no history for example-id-0007"],
    });
    expect(part.ok && part.data.map((w) => w.steward)).toEqual(["gamma", "alpha"]);
  });

  test("failing bellhop agents fail the part", async () => {
    const part = await clockPart(
      good(conversations, CONVERSATIONS),
      failed("daemon down", { source: "bellhop", command: "bellhop agents --json" }),
      "example-clock",
      histories({}).get,
    );
    expect(part).toMatchObject({ ok: false, error: { source: "bellhop", message: "daemon down" } });
  });
});
