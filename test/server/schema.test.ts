import { expect, test } from "vitest";
import { z } from "zod";
import { camelKeys, orNull } from "../../src/server/schema";

test("camelKeys renames snake_case keys of the parsed object", () => {
  const schema = camelKeys(z.object({ session_id: z.string(), used_5h_percent: z.number() }));
  expect(schema.parse({ session_id: "s", used_5h_percent: 3 })).toEqual({
    sessionId: "s",
    used5hPercent: 3,
  });
});

test("orNull turns a missing or null value into null", () => {
  const schema = z.object({ title: orNull(z.string()) });
  expect(schema.parse({})).toEqual({ title: null });
  expect(schema.parse({ title: null })).toEqual({ title: null });
  expect(schema.parse({ title: "x" })).toEqual({ title: "x" });
});
