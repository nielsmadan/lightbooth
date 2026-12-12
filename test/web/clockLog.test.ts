import { describe, expect, test } from "vitest";
import type { ClockLogEntry } from "../../src/shared/api";
import {
  awaitFresh,
  firstPageArrived,
  mergeEntries,
  nextCursor,
  olderCursor,
  olderPageLoaded,
  startLog,
} from "../../src/web/clockLog";

const entry = (id: string, detail: string | null = null): ClockLogEntry => ({
  id,
  at: 100,
  runId: "run-1",
  triggerId: null,
  action: "tick",
  target: null,
  outcome: "fired",
  outcomeClass: "ok",
  detail,
  job: null,
  exit: null,
  durationMs: null,
  decision: null,
  sessionId: null,
  bellhopMessageId: null,
  message: null,
  cause: null,
});

describe("mergeEntries", () => {
  test("keeps one entry per id, taking the incoming copy", () => {
    const merged = mergeEntries(
      [entry("event:1", "old"), entry("event:2")],
      [entry("event:1", "new"), entry("event:3")],
    );
    expect(merged.map((e) => [e.id, e.detail])).toEqual([
      ["event:1", "new"],
      ["event:2", null],
      ["event:3", null],
    ]);
  });
});

describe("olderCursor", () => {
  test("starts from the first page's cursor until an older page is loaded", () => {
    expect(olderCursor(undefined, "event:9")).toBe("event:9");
    expect(olderCursor("event:4", "event:9")).toBe("event:4");
    expect(olderCursor(null, "event:9")).toBeNull();
  });
});

describe("loaded log", () => {
  const note = { fetchedAt: "2026-01-01T12:00:00Z", warnings: [], stale: null };
  const first = { entries: [entry("event:9"), entry("event:8")], nextBefore: "event:8" };
  const loaded = olderPageLoaded(
    startLog(first),
    { entries: [entry("event:7")], nextBefore: null },
    note,
  );

  test("merges a new first page that overlaps the loaded entries", () => {
    const next = firstPageArrived(loaded, {
      entries: [entry("event:10"), entry("event:9")],
      nextBefore: "event:9",
    });
    expect([next.kept.map((e) => e.id), nextCursor(next, first)]).toEqual([
      ["event:9", "event:8", "event:7", "event:10"],
      null,
    ]);
  });

  test("starts over from a new first page that shares no entry", () => {
    const fresh = { entries: [entry("event:30")], nextBefore: "event:30" };
    const next = firstPageArrived(loaded, fresh);
    expect([next.kept.map((e) => e.id), nextCursor(next, fresh)]).toEqual([
      ["event:30"],
      "event:30",
    ]);
  });

  test("offers no cursor while awaiting a fresh first page, then starts from it", () => {
    const waiting = awaitFresh(startLog(first), "event:8");
    expect(nextCursor(waiting, first)).toBeNull();
    const fresh = { entries: first.entries, nextBefore: "event:9" };
    expect(nextCursor(firstPageArrived(waiting, fresh), fresh)).toBe("event:9");
  });

  test("keeps waiting while the first page still ends at the rejected cursor", () => {
    const waiting = awaitFresh(startLog(first), "event:8");
    expect(nextCursor(firstPageArrived(waiting, first), first)).toBeNull();
  });

  test("starts over at the first page's boundary after a deeper cursor is rejected", () => {
    const waiting = awaitFresh(loaded, "event:5");
    const next = firstPageArrived(waiting, first);
    expect([next.kept.map((e) => e.id), nextCursor(next, first)]).toEqual([
      ["event:9", "event:8"],
      "event:8",
    ]);
  });

  test("shows the end when the awaited first page has no older cursor", () => {
    const waiting = awaitFresh(startLog(first), "event:8");
    const whole = { entries: first.entries, nextBefore: null };
    const next = firstPageArrived(waiting, whole);
    expect([next.rejected, nextCursor(next, whole)]).toEqual([null, null]);
  });

  test("keeps the note of an older page that had warnings", () => {
    const warned = { ...note, warnings: ["1 slimemold records skipped"] };
    const next = olderPageLoaded(startLog(first), { entries: [], nextBefore: null }, warned);
    expect(next.notes).toEqual([warned]);
  });
});
