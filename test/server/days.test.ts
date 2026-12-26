import { expect, test } from "vitest";
import { dayKey } from "../../src/server/days";

test("dayKey is the UTC calendar day", () => {
  expect(dayKey(Date.parse("2026-12-10T23:59:59-02:00"))).toBe("2026-12-11");
});
