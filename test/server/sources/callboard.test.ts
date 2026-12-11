import { describe, expect, test } from "vitest";
import {
  conversations,
  history,
  parseConversations,
  parseHistory,
} from "../../../src/server/sources/callboard";
import { runInvocation } from "../../../src/server/sources/common";
import { fakeRunner, fixture, fixtureText, ok } from "../fixture";

const homeDir = "/opt/example/home";

describe("parseConversations", () => {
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

  test("a conversation without archived is unarchived", () => {
    const parsed = parseConversations({
      schema_version: 1,
      conversations: [{ id: "example-id-9001", kind: "dm", name: null, members: [], last: null }],
    });
    expect(parsed.records[0]?.archived).toBe(false);
  });
});

describe("parseHistory", () => {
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
      bodyTruncated: false,
    });
    const seqs = parsed.records.map((m) => m.seq);
    expect(seqs).toEqual([...seqs].sort((a, b) => a - b));
  });

  test("clock history alternates clock and steward", () => {
    const parsed = parseHistory(fixture("cb-history-clock.json"));
    expect(parsed.records.at(-1)?.sender).toBe("example-clock");
  });
});

describe("invocations", () => {
  test("conversations runs the exact command", async () => {
    const { runner, calls } = fakeRunner(() => ok(fixtureText("cb-conversations.json")));
    await runInvocation(runner, { executable: "callboard", homeDir }, conversations);
    expect(calls.map((c) => [c.executable, ...c.args])).toEqual([
      ["callboard", "admin", "conversations", "--json"],
    ]);
  });

  test("history passes the conversation id and limit", async () => {
    const { runner, calls } = fakeRunner(() => ok(fixtureText("cb-history-clock.json")));
    await runInvocation(runner, { executable: "callboard", homeDir }, history("example-id-0001"));
    expect(calls[0]?.args).toEqual([
      "admin",
      "history",
      "example-id-0001",
      "--limit",
      "30",
      "--json",
      "--messages-only",
    ]);
  });
});
