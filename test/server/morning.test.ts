import { expect, test } from "vitest";
import { nextMorning } from "../../src/server/morning";

const BERLIN = "Europe/Berlin";

test.each([
  [
    "an afternoon goes to tomorrow",
    "2026-12-25T14:35:00+01:00",
    BERLIN,
    "2026-12-26T09:00:00+01:00",
  ],
  [
    "just before 08:00 stays today",
    "2026-12-25T07:59:59+01:00",
    BERLIN,
    "2026-12-25T09:00:00+01:00",
  ],
  ["08:00 is one hour away", "2026-12-25T08:00:00+01:00", BERLIN, "2026-12-25T09:00:00+01:00"],
  [
    "just after 08:00 goes to tomorrow",
    "2026-12-25T08:00:01+01:00",
    BERLIN,
    "2026-12-26T09:00:00+01:00",
  ],
  [
    "just before 09:00 goes to tomorrow",
    "2026-12-25T08:59:59+01:00",
    BERLIN,
    "2026-12-26T09:00:00+01:00",
  ],
  [
    "just after midnight stays today",
    "2026-12-25T00:01:00+01:00",
    BERLIN,
    "2026-12-25T09:00:00+01:00",
  ],
  ["the year ends", "2026-12-31T20:00:00+01:00", BERLIN, "2027-01-01T09:00:00+01:00"],
  ["clocks go forward overnight", "2026-03-28T20:00:00+01:00", BERLIN, "2026-03-29T09:00:00+02:00"],
  [
    "clocks go forward west of UTC",
    "2026-03-07T20:00:00-08:00",
    "America/Los_Angeles",
    "2026-03-08T09:00:00-07:00",
  ],
  ["clocks go back overnight", "2026-10-24T20:00:00+02:00", BERLIN, "2026-10-25T09:00:00+01:00"],
  ["in the hour that repeats", "2026-10-25T02:30:00+01:00", BERLIN, "2026-10-25T09:00:00+01:00"],
  ["the UTC day is behind", "2026-12-25T23:30:00Z", "Asia/Kolkata", "2026-12-26T09:00:00+05:30"],
  ["west of UTC", "2026-12-26T02:00:00Z", "America/New_York", "2026-12-26T09:00:00-05:00"],
  ["UTC", "2026-12-25T12:00:00Z", "UTC", "2026-12-26T09:00:00+00:00"],
])("%s", (_name, now, timeZone, expected) => {
  expect(nextMorning(Date.parse(now), timeZone)).toBe(expected);
});
