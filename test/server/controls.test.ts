import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, test, vi } from "vitest";
import { createApp } from "../../src/server/app";
import { parseConfig } from "../../src/server/config";
import { newPageToken, pageOrigin, sameToken } from "../../src/server/controls";
import { RunError, type RunResult } from "../../src/server/run";
import { fakeRunner, ok } from "./fixture";

const roots: string[] = [];
function webRootWith(page: string): string {
  const root = mkdtempSync(join(tmpdir(), "lightbooth-controls-"));
  roots.push(root);
  writeFileSync(join(root, "index.html"), page);
  return root;
}
const webRoot = webRootWith("<!doctype html><head><title>example</title></head><body></body>");
afterAll(() => {
  for (const root of roots) rmSync(root, { recursive: true, force: true });
});

const TOKEN = "example-page-token";
const HOST = "127.0.0.1:7480";
const LOGIN = "you@example.com";
const START = Date.parse("2026-12-25T14:00:00+01:00");
const UNTIL = "2026-12-26T09:00:00+01:00";

const item = (key: string) => ({ kind: "task", key, title: `Example ${key}` });
const snoozed = (key: string) => ({
  ...item(key),
  until: "2026-12-26T08:00:00Z",
  snoozed_at: "2026-12-25T13:00:00Z",
});
const LIST = { complete: true, problems: [], items: [item("EX-1")], snoozed: [snoozed("EX-2")] };

const workDocument = (list: object) =>
  JSON.stringify({
    schema_version: 1,
    generated_at: 1766400000,
    sources: {},
    owners: [],
    unowned: { count: 0, counts: {}, tasks: [] },
    waiting_for_maintainer: list,
  });

const snoozedAnswer = JSON.stringify({
  event: "waiting-snooze",
  status: "snoozed",
  key: "EX-1",
  until: "2026-12-26T08:00:00Z",
  snoozed_at: "2026-12-25T13:00:00Z",
});

const pullsDocument = JSON.stringify({
  schema_version: 1,
  generated_at: 1766400000,
  maintainer: "alpha",
  repos: [],
});

const refreshedAnswer = JSON.stringify({
  event: "waiting-refresh",
  status: "refreshed",
  refreshed_at: "2026-12-25T13:00:00Z",
  complete: true,
  problems: [],
});

type Options = {
  enabled?: boolean;
  auth?: "local" | "tailscale";
  list?: object;
  work?: RunResult;
  pulls?: RunResult;
  answer?: RunResult | Error | Promise<RunResult> | (() => RunResult | Error | Promise<RunResult>);
  page?: string;
};

function setup(options: Options = {}) {
  const { enabled = true, auth = "local", list = LIST, answer = ok(snoozedAnswer) } = options;
  const { runner, calls } = fakeRunner((req) => {
    if (req.args[0] === "work") return options.work ?? ok(workDocument(list));
    if (req.args[0] === "pulls") return options.pulls ?? ok(pullsDocument);
    return typeof answer === "function" ? answer() : answer;
  });
  const clock = { now: START };
  const logs: string[] = [];
  const app = createApp({
    config: parseConfig(
      `auth = "${auth}"\nallowed_logins = ["${LOGIN}"]\n[recent]\ngroup = "crew"\n[controls]\nenabled = ${enabled}\n`,
      "/opt/example/home",
    ),
    runners: {
      bellhop: runner,
      hooklinesinker: runner,
      callboard: runner,
      ringleader: runner,
      slimemold: runner,
    },
    peerAddress: () => "127.0.0.1",
    now: () => clock.now,
    webRoot: options.page === undefined ? webRoot : webRootWith(options.page),
    pageToken: TOKEN,
    timeZone: "Europe/Berlin",
    log: (line) => logs.push(line),
    homeDir: "/opt/example/home",
  });
  const send = (
    path: string,
    body: unknown = { key: "EX-1" },
    headers: Record<string, string | null> = {},
    method = "POST",
  ) => {
    const all: Record<string, string | null> = {
      Host: HOST,
      Origin: `http://${HOST}`,
      "X-Lightbooth-Token": TOKEN,
      ...headers,
    };
    const sent = Object.entries(all).flatMap(([k, v]) => (v === null ? [] : [[k, v]]));
    return app.request(`/api/waiting/${path}`, {
      method,
      headers: Object.fromEntries(sent),
      ...(method === "GET" ? {} : { body: typeof body === "string" ? body : JSON.stringify(body) }),
    });
  };
  const get = (path: string) => app.request(path, { headers: { Host: HOST } });
  const writes = () => calls.filter(({ args }) => args[0] === "waiting");
  const reads = () => calls.filter(({ args }) => args[0] === "work").length;
  const pullReads = () => calls.filter(({ args }) => args[0] === "pulls").length;
  return { send, get, calls, writes, reads, pullReads, logs, clock };
}

describe("a write from the page", () => {
  test("puts an item off until the next morning of the server's time zone", async () => {
    const { send, writes, logs } = setup();
    const res = await send("snooze");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      status: "snoozed",
      until: "2026-12-26T08:00:00Z",
    });
    expect(
      writes().map(({ executable, args, timeoutMs }) => [executable, args, timeoutMs]),
    ).toEqual([["slimemold", ["waiting", "snooze", "EX-1", "--until", UNTIL], 35_000]]);
    expect(logs).toEqual(["waiting snooze: EX-1: snoozed"]);
  });

  test.each(["unsnoozed", "not-snoozed"])("shows a snoozed item again: %s", async (status) => {
    const { send, writes } = setup({ answer: ok(JSON.stringify({ status, key: "EX-2" })) });
    const res = await send("unsnooze", { key: "EX-2" });
    expect([res.status, await res.json()]).toEqual([200, { status }]);
    expect(writes().map(({ args }) => args)).toEqual([["waiting", "unsnooze", "EX-2"]]);
  });

  test("the next read runs the work command again", async () => {
    const { send, get, reads } = setup();
    await get("/api/work");
    await send("snooze");
    expect(reads()).toBe(1);
    await get("/api/work");
    expect(reads()).toBe(2);
  });

  test("a list read while the command runs does not count as fresh afterwards", async () => {
    let finish: (result: RunResult) => void = () => {};
    const answer = new Promise<RunResult>((resolve) => {
      finish = resolve;
    });
    const { send, get, reads, writes, clock } = setup({ answer });
    await get("/api/work");
    const press = send("snooze");
    await vi.waitFor(() => expect(writes()).toHaveLength(1));
    clock.now += 60_000;
    await get("/api/work");
    expect(reads()).toBe(2);
    finish(ok(snoozedAnswer));
    expect((await press).status).toBe(200);
    await get("/api/work");
    expect(reads()).toBe(3);
  });

  test("a second press uses the last good list and does not wait for the reload", async () => {
    const { send, reads, writes } = setup();
    await send("snooze");
    await send("snooze");
    expect([reads(), writes().length]).toEqual([1, 2]);
  });

  test.each(["unknown-key", "until-past", "until-too-far", "list-unavailable"])(
    "passes the refusal %s on as an answer",
    async (reason) => {
      const stdout = JSON.stringify({ event: "waiting-snooze", status: "refused", reason });
      const { send, get, reads } = setup({ answer: { exitCode: 1, stdout, stderr: "" } });
      const res = await send("snooze");
      expect([res.status, await res.json()]).toEqual([200, { status: "refused", reason }]);
      await get("/api/work");
      expect(reads()).toBe(2);
    },
  );

  test.each<[string, RunResult | Error, string]>([
    [
      "an error document",
      { exitCode: 1, stdout: '{"status":"error","error":"example not writable"}', stderr: "" },
      "example not writable",
    ],
    [
      "wrong arguments",
      { exitCode: 2, stdout: "", stderr: "usage: example\nexample: error: bad time" },
      "example: error: bad time",
    ],
    ["an unknown status", ok('{"status":"example"}'), "unexpected slimemold output"],
    [
      "the answer of the other command",
      ok('{"status":"unsnoozed"}'),
      "unexpected slimemold output",
    ],
    [
      "a timeout",
      new RunError("ETIMEDOUT", "timed out after 35000 ms"),
      "timed out after 35000 ms",
    ],
  ])("answers %s with 502 and its text", async (_name, answer, text) => {
    const { send, get, reads } = setup({ answer });
    const res = await send("snooze");
    expect(res.status).toBe(502);
    expect(((await res.json()) as { error: string }).error).toContain(text);
    await get("/api/work");
    expect(reads()).toBe(2);
  });
});

describe("answering a confirmation", () => {
  const marked = { ...item("EX-3"), needs: "confirm" };
  const list = {
    ...LIST,
    items: [...LIST.items, marked, { ...marked, key: "EX-4", kind: "pull" }],
    snoozed: [{ ...snoozed("EX-2"), needs: "confirm" }],
  };
  const body = { key: marked.key, outcome: "confirm", text: "-Grüße\nZweite Zeile\n" };

  test.each(["confirm", "error"])(
    "sends %s with the exact text on stdin and invalidates work",
    async (outcome) => {
      const { send, get, writes, reads, logs } = setup({
        list,
        answer: ok(
          JSON.stringify({ event: "waiting-answer", status: "answered", outcome, extra: true }),
        ),
      });
      const res = await send("answer", { ...body, outcome });
      expect([res.status, await res.json()]).toEqual([200, { status: "answered", outcome }]);
      expect(writes().map(({ args, stdin, timeoutMs }) => [args, stdin, timeoutMs])).toEqual([
        [["waiting", "answer", "EX-3", `--${outcome}`, "--as-clock"], body.text, 45_000],
      ]);
      expect(logs).toEqual(["waiting answer: EX-3: answered"]);
      await get("/api/work");
      expect(reads()).toBe(2);
    },
  );

  const event = { event: "waiting-answer", key: "EX-3", at: 1798436042 };
  const id = "example-answer-1";
  const confirmed = { status: "answered", outcome: "confirm" };
  const handedBack = { status: "answered", outcome: "error" };
  const refused = { status: "refused", reason: "unknown-key" };
  const failed = { status: "error", error: "answer-command-failed", id };

  test.each([
    { raw: { ...event, ...confirmed, id }, exitCode: 0, expected: confirmed, status: 200 },
    {
      raw: { ...event, ...handedBack, id, notification: "pending" },
      exitCode: 0,
      expected: { ...handedBack, notification: "pending" },
      status: 200,
    },
    {
      raw: { ...event, ...handedBack, id, notification: "no-recipient" },
      exitCode: 0,
      expected: { ...handedBack, notification: "no-recipient" },
      status: 200,
    },
    { raw: { ...event, ...refused }, exitCode: 1, expected: refused, status: 200 },
    { raw: { ...event, ...failed }, exitCode: 1, expected: failed, status: 502 },
  ])(
    "passes through the waiting-answer result $raw",
    async ({ raw, exitCode, expected, status }) => {
      const { send, get, reads, logs } = setup({
        list,
        answer: { ...ok(JSON.stringify(raw)), exitCode },
      });
      const res = await send("answer", {
        ...body,
        outcome: "outcome" in raw ? raw.outcome : "confirm",
      });
      expect([res.status, await res.json()]).toEqual([status, expected]);
      expect(logs).toEqual([`waiting answer: EX-3: ${raw.status}`]);
      await get("/api/work");
      expect(reads()).toBe(2);
    },
  );

  test.each(["EX-1", "EX-2", "EX-4", "EX-9"])(
    "rejects %s outside active confirmations",
    async (key) => {
      const { send, writes } = setup({ list });
      expect((await send("answer", { ...body, key })).status).toBe(410);
      expect(writes()).toEqual([]);
    },
  );

  test("checks the last good list and leaves final eligibility to the command", async () => {
    const { send, get, reads, writes } = setup({
      list,
      answer: { ...ok(JSON.stringify({ status: "refused", reason: "unknown-key" })), exitCode: 1 },
    });
    await get("/api/work");
    const result = await send("answer", body);
    expect(await result.json()).toEqual({ status: "refused", reason: "unknown-key" });
    expect([reads(), writes().length]).toEqual([1, 1]);
  });

  test("accepts a full note even with JSON escaping", async () => {
    const text = `${"\n".repeat(4094)}ü`;
    const { send, writes } = setup({
      list,
      answer: ok(
        JSON.stringify({ event: "waiting-answer", status: "answered", outcome: "confirm" }),
      ),
    });
    expect((await send("answer", { ...body, text })).status).toBe(200);
    expect(writes()[0]?.stdin).toBe(text);
  });

  test.each([
    { ...body, outcome: "close" },
    { ...body, key: "--error" },
    { ...body, text: null },
    { ...body, text: `${"ü".repeat(2048)}x` },
    { ...body, text: "x".repeat(4097) },
    { ...body, other: true },
  ])("rejects an invalid answer before reading the list", async (invalid) => {
    const { send, calls } = setup({ list });
    expect((await send("answer", invalid)).status).toBe(400);
    expect(calls).toEqual([]);
  });

  test("refuses an unavailable list", async () => {
    const { send, writes } = setup({
      work: { exitCode: 1, stdout: "", stderr: "Example failure" },
    });
    expect((await send("answer", body)).status).toBe(409);
    expect(writes()).toEqual([]);
  });

  test("a failed command cannot report a recorded answer", async () => {
    const { send } = setup({
      list,
      answer: { ...ok(JSON.stringify({ status: "answered", outcome: "confirm" })), exitCode: 1 },
    });
    expect((await send("answer", body)).status).toBe(502);
  });

  test("passes a refusal through and invalidates work", async () => {
    const answer = { status: "refused", reason: "example-unknown-reason" };
    const { send, get, reads } = setup({
      list,
      answer: { ...ok(JSON.stringify(answer)), exitCode: 1 },
    });
    const res = await send("answer", { ...body, text: "" });
    expect([res.status, await res.json()]).toEqual([200, answer]);
    await get("/api/work");
    expect(reads()).toBe(2);
  });

  test.each([
    [1, 502],
    [2, 501],
  ])("keeps stdout and stderr out of logs on exit %i", async (exitCode, status) => {
    const { send, get, reads, logs } = setup({
      list,
      answer: {
        exitCode,
        stdout: JSON.stringify({ status: "error", error: body.text }),
        stderr: body.text,
      },
    });
    expect((await send("answer", body)).status).toBe(status);
    expect(logs).toEqual([
      exitCode === 1 ? "waiting answer: EX-3: error" : "waiting answer failed: EX-3",
    ]);
    await get("/api/work");
    expect(reads()).toBe(2);
  });
});

describe("refreshing the waiting list", () => {
  test("runs slimemold waiting refresh and invalidates both work and pulls caches", async () => {
    const { send, get, writes, reads, pullReads, logs } = setup({ answer: ok(refreshedAnswer) });
    await get("/api/work");
    await get("/api/pulls");
    expect([reads(), pullReads()]).toEqual([1, 1]);

    const res = await send("refresh", "");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      status: "refreshed",
      refreshedAt: "2026-12-25T13:00:00Z",
      complete: true,
      problems: [],
    });
    expect(
      writes().map(({ executable, args, timeoutMs }) => [executable, args, timeoutMs]),
    ).toEqual([["slimemold", ["waiting", "refresh"], 35_000]]);
    expect(logs).toEqual(["waiting refresh: refreshed"]);

    await get("/api/work");
    await get("/api/pulls");
    expect([reads(), pullReads()]).toEqual([2, 2]);
  });

  test("passes an incomplete refresh with its problems", async () => {
    const stdout = JSON.stringify({
      event: "waiting-refresh",
      status: "refreshed",
      refreshed_at: "2026-12-25T13:00:00Z",
      complete: false,
      problems: ["github search failed"],
    });
    const { send, logs } = setup({ answer: ok(stdout) });
    const res = await send("refresh", "");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      status: "refreshed",
      refreshedAt: "2026-12-25T13:00:00Z",
      complete: false,
      problems: ["github search failed"],
    });
    expect(logs).toEqual(["waiting refresh: refreshed (incomplete)"]);
  });

  test.each([
    ["pending", "not-picked-up"],
    ["pending", "still-running"],
    ["pending", "example-unknown-reason"],
    ["refused", "not-configured"],
  ] as const)(
    "passes %s (%s) on as an answer and invalidates both caches",
    async (status, reason) => {
      const stdout = JSON.stringify({ event: "waiting-refresh", status, reason });
      const { send, get, reads, pullReads } = setup({
        answer: { exitCode: 1, stdout, stderr: "" },
      });
      await get("/api/work");
      await get("/api/pulls");
      const res = await send("refresh", "");
      expect([res.status, await res.json()]).toEqual([200, { status, reason }]);
      await get("/api/work");
      await get("/api/pulls");
      expect([reads(), pullReads()]).toEqual([2, 2]);
    },
  );

  test("answers exit 2 with 501 and usage text, and invalidates both caches", async () => {
    const { send, get, reads, pullReads, logs } = setup({
      answer: {
        exitCode: 2,
        stdout: "",
        stderr: "usage: slimemold waiting\ninvalid choice: 'refresh'",
      },
    });
    await get("/api/work");
    await get("/api/pulls");
    const res = await send("refresh", "");
    expect(res.status).toBe(501);
    expect(((await res.json()) as { error: string }).error).toContain("invalid choice: 'refresh'");
    expect(logs).toEqual(["waiting refresh failed: invalid choice: 'refresh'"]);
    await get("/api/work");
    await get("/api/pulls");
    expect([reads(), pullReads()]).toEqual([2, 2]);
  });

  test.each<[string, RunResult | Error, string]>([
    [
      "an error document",
      {
        exitCode: 1,
        stdout: '{"event":"waiting-refresh","status":"error","error":"example failure"}',
        stderr: "",
      },
      "example failure",
    ],
    [
      "an unknown status",
      ok('{"event":"waiting-refresh","status":"example-unknown"}'),
      "unexpected slimemold output",
    ],
    [
      "a timeout",
      new RunError("ETIMEDOUT", "timed out after 35000 ms"),
      "timed out after 35000 ms",
    ],
  ])("answers %s with 502 and invalidates both caches", async (_name, answer, text) => {
    const { send, get, reads, pullReads } = setup({ answer });
    await get("/api/work");
    await get("/api/pulls");
    const res = await send("refresh", "");
    expect(res.status).toBe(502);
    expect(((await res.json()) as { error: string }).error).toContain(text);
    await get("/api/work");
    await get("/api/pulls");
    expect([reads(), pullReads()]).toEqual([2, 2]);
  });

  test("two simultaneous requests share one process and its result", async () => {
    let finish: (result: RunResult) => void = () => {};
    let started = 0;
    const { send, writes } = setup({
      answer: () => {
        started += 1;
        return new Promise<RunResult>((resolve) => {
          finish = resolve;
        });
      },
    });
    const first = send("refresh", "");
    const second = send("refresh", "");
    await vi.waitFor(() => expect(started).toBe(1));
    expect(writes()).toHaveLength(1);
    finish(ok(refreshedAnswer));
    const [r1, r2] = await Promise.all([first, second]);
    expect([r1.status, r2.status]).toEqual([200, 200]);
    expect(await r1.json()).toEqual(await r2.json());
    expect(writes()).toHaveLength(1);

    const third = send("refresh", "");
    await vi.waitFor(() => expect(started).toBe(2));
    finish(ok(refreshedAnswer));
    expect((await third).status).toBe(200);
    expect(writes()).toHaveLength(2);
  });

  test("refuses a non-empty body with 400 and a large body with 413", async () => {
    const { send, calls } = setup({ answer: ok(refreshedAnswer) });
    expect((await send("refresh", { key: "EX-1" })).status).toBe(400);
    expect((await send("refresh", "x".repeat(5000))).status).toBe(413);
    expect(calls).toEqual([]);
  });
});

describe("the request checks", () => {
  test.each<[string, Record<string, string | null>]>([
    ["a missing Origin", { Origin: null }],
    ["a foreign Origin", { Origin: "https://evil.example" }],
    ["an opaque Origin", { Origin: "null" }],
    ["the Origin of another port", { Origin: "http://127.0.0.1:9999" }],
    ["the Origin of another scheme", { Origin: `https://${HOST}` }],
    ["the other loopback name", { Origin: "http://localhost:7480" }],
    ["a missing token", { "X-Lightbooth-Token": null }],
    ["a wrong token", { "X-Lightbooth-Token": "example-page-tokeX" }],
    ["a longer token", { "X-Lightbooth-Token": `${TOKEN}x` }],
    ["a foreign Host", { Host: "evil.example", Origin: "https://evil.example" }],
  ])("refuse %s with 403 and run nothing", async (_name, headers) => {
    const { send, calls } = setup();
    expect(
      (await send("answer", { key: "EX-1", outcome: "error", text: "" }, headers)).status,
    ).toBe(403);
    for (const path of ["snooze", "unsnooze", "refresh"]) {
      expect((await send(path, path === "refresh" ? "" : { key: "EX-1" }, headers)).status).toBe(
        403,
      );
    }
    expect(calls).toEqual([]);
  });

  test.each(["GET", "PUT", "DELETE", "OPTIONS"])("refuse %s", async (method) => {
    const { send, calls } = setup();
    expect((await send("snooze", { key: "EX-1" }, {}, method)).status).toBe(403);
    expect((await send("refresh", "", {}, method)).status).toBe(403);
    expect(calls).toEqual([]);
  });

  test("in tailscale mode need the login and the https origin of the tailnet name", async () => {
    const { send, writes } = setup({ auth: "tailscale" });
    const host = "studio.example.ts.net";
    const login = { "Tailscale-User-Login": LOGIN };
    const status = async (headers: Record<string, string>) =>
      (await send("snooze", { key: "EX-1" }, { Host: host, ...headers })).status;
    expect(await status({ Origin: `https://${host}` })).toBe(403);
    expect(await status({ ...login, Origin: `http://${host}` })).toBe(403);
    expect(writes()).toEqual([]);
    expect(await status({ ...login, Origin: `https://${host}` })).toBe(200);
    expect((await send("refresh", "", { Host: host, Origin: `https://${host}` })).status).toBe(403);
    expect(
      (await send("refresh", "", { Host: host, ...login, Origin: `http://${host}` })).status,
    ).toBe(403);
  });
});

describe("the key", () => {
  test.each<[string, unknown]>([
    ["no JSON", "{"],
    ["no key", {}],
    ["an empty key", { key: "" }],
    ["a key that is no text", { key: 1 }],
    ["a key over 200 characters", { key: "x".repeat(201) }],
    ["a control character", { key: "EX\n1" }],
    ["a NUL", { key: "EX-1\0" }],
    ["a key that reads as an option", { key: "--until" }],
    ["a time chosen by the client", { key: "EX-1", until: "2027-01-01T00:00:00Z" }],
  ])("is refused with 400 for %s", async (_name, body) => {
    const listed = [item("--until"), item("EX\n1"), item("EX-1"), item("x".repeat(201))];
    const { send, calls } = setup({ list: { ...LIST, items: listed } });
    expect((await send("snooze", body)).status).toBe(400);
    expect(calls).toEqual([]);
  });

  test("may have 200 characters", async () => {
    const key = "x".repeat(200);
    const { send } = setup({ list: { ...LIST, items: [item(key)] } });
    expect((await send("snooze", { key })).status).toBe(200);
  });

  test("must be in the matching list", async () => {
    const { send, writes } = setup();
    expect((await send("snooze", { key: "EX-9" })).status).toBe(410);
    expect((await send("snooze", { key: "EX-2" })).status).toBe(410);
    expect((await send("unsnooze", { key: "EX-1" })).status).toBe(410);
    expect(writes()).toEqual([]);
  });

  test("a large body is refused", async () => {
    const { send, calls } = setup();
    expect((await send("snooze", { key: "x".repeat(5000) })).status).toBe(413);
    expect(calls).toEqual([]);
  });

  test.each<[string, Options]>([
    [
      "a Slime Mold without the feature",
      { list: { complete: true, problems: [], items: [item("EX-1")] } },
    ],
    ["a failed list", { work: { exitCode: 1, stdout: "", stderr: "example failure" } }],
  ])("cannot be changed with %s", async (_name, options) => {
    const { send, writes } = setup(options);
    expect((await send("snooze")).status).toBe(409);
    expect(writes()).toEqual([]);
  });
});

describe("the switch", () => {
  test("off leaves no write route and no token in the page", async () => {
    const { send, get, calls } = setup({ enabled: false });
    expect((await send("answer", { key: "EX-1", outcome: "error", text: "" })).status).toBe(404);
    expect((await send("snooze")).status).toBe(404);
    expect((await send("unsnooze", { key: "EX-2" })).status).toBe(404);
    expect((await send("refresh", "")).status).toBe(404);
    expect(calls).toEqual([]);
    const page = await get("/");
    expect(page.headers.get("cache-control")).toBe("no-cache");
    expect(await page.text()).toBe(
      "<!doctype html><head><title>example</title></head><body></body>",
    );
  });

  test("on puts the token into the page, which no other site may frame", async () => {
    const { get } = setup();
    for (const path of ["/", "/index.html"]) {
      const page = await get(path);
      expect(page.headers.get("cache-control")).toBe("no-store");
      expect(page.headers.get("x-frame-options")).toBe("DENY");
      expect(page.headers.get("content-security-policy")).toBe("frame-ancestors 'none'");
      expect(await page.text()).toContain(
        `<meta name="lightbooth-page-token" content="${TOKEN}" /></head>`,
      );
    }
  });

  test("a page that cannot hold the token fails loudly", async () => {
    const { get, logs } = setup({ page: "<!doctype html><body></body>" });
    expect((await get("/")).status).toBe(500);
    expect(logs).toEqual(["request failed: GET /: index.html has no </head> for the page token"]);
  });
});

test("every start has its own token", () => {
  const [first, second] = [newPageToken(), newPageToken()];
  expect(first).toMatch(/^[\w-]{43}$/);
  expect(first).not.toBe(second);
});

test.each([
  ["127.0.0.1:7480", "http://127.0.0.1:7480"],
  ["LOCALHOST:7480", "http://localhost:7480"],
  ["[::1]:7480", "http://[::1]:7480"],
  ["studio.example.ts.net", "https://studio.example.ts.net"],
])("the page at %s has the origin %s", (host, origin) => {
  expect(pageOrigin(host)).toBe(origin);
});

test.each([
  [undefined, false],
  ["", false],
  ["example", true],
  ["examplé", false],
])("compares the token %j", (sent, same) => {
  expect(sameToken(sent, "example")).toBe(same);
});
