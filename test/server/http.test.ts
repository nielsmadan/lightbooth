import { Hono } from "hono";
import { describe, expect, test } from "vitest";
import { errorResponse } from "../../src/server/http";

describe("errorResponse", () => {
  test("answers with the status and a JSON error body", async () => {
    const app = new Hono();
    app.get("*", (c) => errorResponse(c, 503, "example unavailable"));
    const res = await app.request("/");
    expect(res.status).toBe(503);
    expect(res.headers.get("content-type")).toMatch(/^application\/json/);
    expect(await res.json()).toEqual({ error: "example unavailable" });
  });
});
