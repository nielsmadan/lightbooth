import { describe, expect, test } from "vitest";
import { SourceFailure } from "../../src/server/errors";
import { type Feed, type Fetched, sourced, valueOrNull } from "../../src/server/sourced";

const T0 = Date.parse("2026-12-10T22:00:00Z");

interface Value {
  n: number;
  warnings: string[];
}

const feed = (command: string, label?: string): Feed => ({
  source: "bellhop",
  command,
  ...(label ? { label } : {}),
});

type Good = Extract<Fetched<Value>, { ok: true }>;

const good = (command: string, n: number, warnings: string[] = [], loadedAt = T0): Good => ({
  ok: true,
  value: { n, warnings },
  loadedAt,
  staleError: null,
  feed: feed(command),
});

const stale = (command: string, n: number, message: string): Good => ({
  ...good(command, n),
  staleError: new Error(message),
});

const failed = (command: string, error: unknown, loadedAt = T0): Fetched<Value> => ({
  ok: false,
  error: typeof error === "string" ? new Error(error) : error,
  loadedAt,
  feed: feed(command),
});

describe("sourced", () => {
  test("builds from the required values with the oldest required load time", () => {
    const part = sourced(
      { required: { a: good("a", 1, [], T0 + 5_000), b: good("b", 2, [], T0) }, optional: {} },
      (required) => required.a.value.n + required.b.value.n,
    );
    expect(part).toEqual({
      ok: true,
      data: 3,
      fetchedAt: "2026-12-10T22:00:00.000Z",
      warnings: [],
      stale: null,
    });
  });

  test("a failed required source fails the part, keeping the other required warnings", () => {
    const part = sourced(
      { required: { a: good("a", 1, ["w-a"]), b: failed("b", "boom", T0 + 1_000) }, optional: {} },
      () => 0,
    );
    expect(part).toEqual({
      ok: false,
      error: { source: "bellhop", command: "b", message: "boom" },
      fetchedAt: "2026-12-10T22:00:01.000Z",
      warnings: ["w-a"],
    });
  });

  test("a SourceFailure keeps its own source and command", () => {
    const error = new SourceFailure({ source: "callboard", command: "cb x", message: "locked" });
    const part = sourced({ required: { a: failed("a", error) }, optional: {} }, () => 0);
    expect(part.ok === false && part.error).toEqual({
      source: "callboard",
      command: "cb x",
      message: "locked",
    });
  });

  test("a stale required source marks the part stale", () => {
    const part = sourced({ required: { a: stale("a", 1, "timed out") }, optional: {} }, () => 0);
    expect(part.ok && part.stale).toEqual({
      source: "bellhop",
      command: "a",
      message: "timed out",
    });
  });

  test("optional sources add their warnings, or say they are unavailable or stale", () => {
    const part = sourced(
      {
        required: { a: good("a", 1) },
        optional: {
          b: good("b", 2, ["w-b"]),
          c: failed("c", "down"),
          d: { ...stale("d", 4, "slow"), feed: feed("d", "history for alpha") },
        },
      },
      (_, optional) => [valueOrNull(optional.b)?.n ?? null, valueOrNull(optional.c)?.n ?? null],
    );
    expect(part).toMatchObject({
      ok: true,
      data: [2, null],
      warnings: ["w-b", "bellhop unavailable: down", "history for alpha stale: slow"],
      stale: null,
    });
  });

  test("exactly repeated warnings appear once, in first-seen order", () => {
    const part = sourced(
      {
        required: { a: good("a", 1, ["w-b", "w-a", "w-b"]) },
        optional: { b: good("b", 2, ["w-a", "w-c"]) },
      },
      () => 0,
    );
    expect(part.warnings).toEqual(["w-b", "w-a", "w-c"]);
  });
});
