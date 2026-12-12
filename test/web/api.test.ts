import { describe, expect, test } from "vitest";
import { ApiError, createClient, describeError } from "../../src/web/api";

function recordingFetch(response: () => Promise<Response>) {
  const calls: { url: string; signal: AbortSignal | null | undefined }[] = [];
  const fetchImpl = ((url: string, init?: RequestInit) => {
    calls.push({ url, signal: init?.signal });
    return response();
  }) as typeof fetch;
  return { calls, fetchImpl };
}

const json = (body: unknown) => Promise.resolve(new Response(JSON.stringify(body)));

describe("createClient", () => {
  test("requests each endpoint under the base url without a doubled slash", async () => {
    const { calls, fetchImpl } = recordingFetch(() => json({}));
    const client = createClient("https://x.test//", fetchImpl);
    const signal = new AbortController().signal;
    await client.fleet(signal);
    await client.recent(signal);
    await client.usage(signal);
    expect(calls.map((c) => c.url)).toEqual([
      "https://x.test/api/fleet",
      "https://x.test/api/recent",
      "https://x.test/api/usage",
    ]);
  });

  test("requests the clock endpoints with the cursor and trace id encoded", async () => {
    const { calls, fetchImpl } = recordingFetch(() => json({}));
    const client = createClient("", fetchImpl);
    const signal = new AbortController().signal;
    await client.clock(signal);
    await client.clockTriggers(signal);
    await client.clockLog("event:42", signal);
    await client.clockTrace("slot:alpha__20260101-1200", signal);
    expect(calls.map((c) => c.url)).toEqual([
      "/api/clock",
      "/api/clock/triggers",
      "/api/clock/log?before=event%3A42",
      "/api/clock/trace/slot%3Aalpha__20260101-1200",
    ]);
  });

  test("uses relative paths by default", async () => {
    const { calls, fetchImpl } = recordingFetch(() => json({}));
    await createClient(undefined, fetchImpl).fleet(new AbortController().signal);
    expect(calls.map((c) => c.url)).toEqual(["/api/fleet"]);
  });

  test("passes the caller's abort signal to fetch", async () => {
    const { calls, fetchImpl } = recordingFetch(() => json({}));
    const signal = new AbortController().signal;
    await createClient("", fetchImpl).recent(signal);
    expect(calls[0]?.signal).toBe(signal);
  });

  test("returns the parsed body", async () => {
    const { fetchImpl } = recordingFetch(() => json({ serverTime: "2026-01-01T12:00:00Z" }));
    const body = await createClient("", fetchImpl).usage(new AbortController().signal);
    expect(body).toEqual({ serverTime: "2026-01-01T12:00:00Z" });
  });

  test("rejects a non-2xx response with its status", async () => {
    const { fetchImpl } = recordingFetch(() =>
      Promise.resolve(new Response("nope", { status: 503 })),
    );
    const error = await createClient("", fetchImpl)
      .fleet(new AbortController().signal)
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).status).toBe(503);
  });

  test("carries the error message of a JSON error body", async () => {
    const { fetchImpl } = recordingFetch(() =>
      Promise.resolve(new Response(JSON.stringify({ error: "not found" }), { status: 404 })),
    );
    const error = await createClient("", fetchImpl)
      .fleet(new AbortController().signal)
      .catch((e: unknown) => e);
    expect(error).toMatchObject({ status: 404, detail: "not found" });
  });

  test("rejects a failed fetch as unreachable", async () => {
    const { fetchImpl } = recordingFetch(() => Promise.reject(new TypeError("down")));
    const error = await createClient("", fetchImpl)
      .fleet(new AbortController().signal)
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).status).toBeNull();
  });
});

describe("ApiError", () => {
  test("names the status in its message", () => {
    expect(new ApiError(500)).toMatchObject({ name: "ApiError", message: "500" });
    expect(new ApiError(null).message).toBe("server unreachable");
  });
});

describe("describeError", () => {
  test("describes forbidden, failed and unreachable requests", () => {
    expect(describeError(new ApiError(403))).toBe("403: not allowed");
    expect(describeError(new ApiError(500))).toBe("500: request failed");
    expect(describeError(new ApiError(null))).toBe("server unreachable");
  });

  test("uses the server's error message when there is one", () => {
    expect(describeError(new ApiError(403, "forbidden: host not allowed"))).toBe(
      "403: forbidden: host not allowed",
    );
  });

  test("treats any other error as unreachable", () => {
    expect(describeError(new TypeError("boom"))).toBe("server unreachable");
  });
});
