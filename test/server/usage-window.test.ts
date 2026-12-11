import { expect, test } from "vitest";
import { dayKey, usageSince } from "../../src/server/usage-window";

test("since is the UTC day days - 1 before today", () => {
  expect(usageSince(Date.parse("2026-12-10T15:00:00Z"), 7)).toBe("2026-12-04");
  expect(usageSince(Date.parse("2026-12-10T23:59:59Z"), 1)).toBe("2026-12-10");
  expect(usageSince(Date.parse("2026-03-01T00:00:00Z"), 2)).toBe("2026-02-28");
});

test("dayKey is the UTC calendar day", () => {
  expect(dayKey(Date.parse("2026-12-10T23:59:59-02:00"))).toBe("2026-12-11");
});
