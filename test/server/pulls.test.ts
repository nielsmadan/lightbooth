import { describe, expect, test } from "vitest";
import type { Feeds } from "../../src/server/feeds";
import { pullsResponse } from "../../src/server/routes";
import { parsePulls } from "../../src/server/sources/slimemold";
import { fixture } from "./fixture";

const input = () => fixture("hand-sm-pulls.json") as Record<string, unknown>;

describe("pulls snapshot", () => {
  test("parses the contract, ignores unknown keys and retains incomplete repositories and nulls", () => {
    const doc = input();
    doc.example_extra = "ignored";
    const result = parsePulls(doc);
    expect(result.maintainer).toBe("gamma");
    expect(result.repos[0]?.pulls[0]).toMatchObject({
      waitingFor: { kind: "maintainer", who: null },
      closedAt: null,
    });
    expect(result.repos[1]).toMatchObject({ readAt: null, complete: false, pulls: [] });
    expect(result).not.toHaveProperty("example_extra");
  });
  test("keeps valid rows and marks a partially malformed repository unread", () => {
    const doc = input();
    const repos = doc.repos as { pulls: unknown[] }[];
    repos[0]?.pulls.push({ title: "broken" });
    const result = parsePulls(doc);
    expect(result.repos[0]?.complete).toBe(false);
    expect(result.repos[0]?.pulls).toHaveLength(4);
    expect(result.warnings).toContain("example-owner/example-repo: 1 slimemold records skipped");
  });
  test("keeps non-GitHub URLs as data", () => {
    const doc = input();
    const repos = doc.repos as { pulls: { url: string }[] }[];
    const pull = repos[0]?.pulls[0];
    if (!pull) throw new Error("missing fixture pull");
    pull.url = "https://example.com/pull/1";
    expect(parsePulls(doc).repos[0]?.pulls[0]?.url).toBe("https://example.com/pull/1");
  });
  test("filters terminal rows at the server's 14-day boundary", async () => {
    const value = parsePulls(input());
    const feed = {
      pulls: async () => ({
        ok: true,
        value,
        loadedAt: 1797000000000,
        staleError: null,
        feed: { source: "slimemold", command: "slimemold pulls --json" },
      }),
    } as unknown as Feeds;
    const atBoundary = await pullsResponse(feed, () => 1797000000000 + 14 * 86400_000);
    expect(
      atBoundary.pulls.ok && atBoundary.pulls.data.repos[0]?.pulls.map((p) => p.state),
    ).toEqual(["open", "draft", "closed", "merged"]);
    const response = await pullsResponse(feed, () => 1797000000000 + 15 * 86400_000);
    expect(response.pulls.ok && response.pulls.data.repos[0]?.pulls.map((p) => p.state)).toEqual([
      "open",
      "draft",
    ]);
  });
});
