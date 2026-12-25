import { describe, expect, test } from "vitest";
import {
  ago,
  clockTime,
  dayTime,
  duration,
  serverNow,
  unixAgo,
  unixIso,
  until,
} from "../../src/web/time";

describe("time", () => {
  test("serverNow adds local elapsed time to the server time", () => {
    expect(serverNow("2026-01-01T12:00:00Z", 1000, 6000)).toBe(Date.parse("2026-01-01T12:00:05Z"));
  });

  test("serverNow ignores a local clock that ran backwards", () => {
    expect(serverNow("2026-01-01T12:00:00Z", 6000, 1000)).toBe(Date.parse("2026-01-01T12:00:00Z"));
  });

  test("ago renders seconds, minutes, hours and days", () => {
    const now = Date.parse("2026-01-10T12:00:00Z");
    expect(ago("2026-01-10T11:59:30Z", now)).toBe("30s ago");
    expect(ago("2026-01-10T11:55:00Z", now)).toBe("5 min ago");
    expect(ago("2026-01-10T09:00:00Z", now)).toBe("3 h ago");
    expect(ago("2026-01-05T12:00:00Z", now)).toBe("5 d ago");
  });

  test("until renders the remaining time and now once passed", () => {
    const now = Date.parse("2026-01-01T12:00:00Z");
    expect(until("2026-01-01T12:10:00Z", now)).toBe("in 10 min");
    expect(until("2026-01-01T14:00:00Z", now)).toBe("in 2 h");
    expect(until("2026-01-01T12:00:10Z", now)).toBe("in <1 min");
    expect(until("2026-01-01T11:00:00Z", now)).toBe("now");
  });
});

describe("clockTime", () => {
  test("formats in the given locale and time zone", () => {
    expect(clockTime("2026-03-05T13:07:00Z", "en-US", "UTC")).toBe("Mar 5, 01:07 PM");
  });
});

describe("dayTime", () => {
  const now = Date.parse("2026-01-01T12:00:00Z");
  test.each([
    ["2026-01-02T09:00:00Z", "Fri 09:00 AM"],
    ["2026-01-08T12:00:00Z", "Jan 8, 12:00 PM"],
    ["not a time", "an unknown time"],
  ])("shows %s as %s", (iso, text) => {
    expect(dayTime(iso, now, "en-US", "UTC")).toBe(text);
  });
});

describe("unixIso", () => {
  test("converts Unix seconds to an ISO time", () => {
    expect(unixIso(1767268800)).toBe("2026-01-01T12:00:00.000Z");
  });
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

test("ages Unix seconds and names an unknown time", () => {
  const now = Date.parse("2026-01-01T12:00:00Z");
  expect(unixAgo(now / 1000 - 300, now)).toBe("5 min ago");
  expect(unixAgo(null, now)).toBe("at an unknown time");
  expect(unixAgo(Number.MAX_VALUE, now)).toBe("at an unknown time");
});
