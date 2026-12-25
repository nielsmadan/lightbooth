import { describe, expect, test } from "vitest";
import {
  duration,
  fullTime,
  futureText,
  instantMs,
  logText,
  pastText,
  serverNow,
  type TimeFormat,
  unixMs,
  waitingText,
} from "../../src/web/time";

const NOW = "2026-01-10T12:00:00Z";
const show = (format: TimeFormat, iso: string, now = NOW) =>
  format(Date.parse(iso), Date.parse(now), "en-US", "UTC");

describe("time", () => {
  test("serverNow adds local elapsed time to the server time", () => {
    expect(serverNow("2026-01-01T12:00:00Z", 1000, 6000)).toBe(Date.parse("2026-01-01T12:00:05Z"));
  });

  test("serverNow ignores a local clock that ran backwards", () => {
    expect(serverNow("2026-01-01T12:00:00Z", 6000, 1000)).toBe(Date.parse("2026-01-01T12:00:00Z"));
  });
});

describe("a past time", () => {
  test.each([
    ["2026-01-10T12:00:03Z", "0s ago"],
    ["2026-01-10T11:59:30Z", "30s ago"],
    ["2026-01-10T11:55:00Z", "5 min ago"],
    ["2026-01-10T09:00:00Z", "3 h ago"],
    ["2026-01-08T11:00:00Z", "2 d ago"],
    ["2026-01-03T12:00:00Z", "7 d ago"],
    ["2026-01-03T11:59:59Z", "Jan 3"],
    ["2025-12-12T09:00:00Z", "Dec 12"],
  ])("%s shows as %s", (iso, text) => {
    expect(show(pastText, iso)).toBe(text);
  });

  test("in a log keeps its date and hour once it is over a day old", () => {
    expect(show(logText, "2026-01-09T12:00:00Z")).toBe("24 h ago");
    expect(show(logText, "2026-01-09T11:59:00Z")).toBe("24 h ago · Jan 9, 11:59 AM");
    expect(show(logText, "2026-01-07T09:00:00Z")).toBe("3 d ago · Jan 7, 09:00 AM");
    expect(show(logText, "2025-12-12T09:00:00Z")).toBe("Dec 12, 09:00 AM");
  });

  test("of something that still waits shows how long, then since when", () => {
    expect(show(waitingText, "2026-01-07T12:00:00Z")).toBe("waiting 3 d");
    expect(show(waitingText, "2025-12-12T09:00:00Z")).toBe("waiting since Dec 12");
  });
});

describe("a future time", () => {
  test.each([
    ["2026-01-10T12:00:10Z", "in <1 min · 12:00 PM"],
    ["2026-01-10T12:10:00Z", "in 10 min · 12:10 PM"],
    ["2026-01-10T15:00:00Z", "in 3 h · 03:00 PM"],
    ["2026-01-11T02:00:00Z", "in 14 h · Sun 02:00 AM"],
    ["2026-01-12T13:00:00Z", "in 2 d · Mon 01:00 PM"],
    ["2026-01-17T12:00:00Z", "in 7 d · Jan 17, 12:00 PM"],
  ])("%s shows as %s", (iso, text) => {
    expect(show(futureText, iso)).toBe(text);
  });

  test("that has passed reads as a past time", () => {
    expect(show(futureText, "2026-01-10T11:00:00Z")).toBe("1 h ago");
  });
});

test("the tooltip carries the full timestamp and its zone", () => {
  expect(fullTime(Date.parse(NOW), "en-US", "UTC")).toBe("Sat, Jan 10, 2026, 12:00:00 PM UTC");
});

test("reads ISO strings, milliseconds and Unix seconds, and knows an unusable time", () => {
  const ms = Date.parse(NOW);
  expect([instantMs(NOW), instantMs(ms), instantMs(unixMs(ms / 1000))]).toEqual([ms, ms, ms]);
  expect([instantMs(null), instantMs("not a time"), instantMs(unixMs(Number.MAX_VALUE))]).toEqual([
    null,
    null,
    null,
  ]);
});

describe("duration", () => {
  test.each([
    [250, "250 ms"],
    [4200, "4.2 s"],
    [42_000, "42 s"],
    [125_000, "2 min 5 s"],
    [7_500_000, "2 h 5 min"],
  ])("formats %d ms as %s", (ms, text) => {
    expect(duration(ms)).toBe(text);
  });
});
