import { describe, expect, test, vi } from "vitest";
import { createApp } from "../../src/server/app";
import { parseConfig } from "../../src/server/config";
import type { Runner } from "../../src/server/run";
import { parseModels } from "../../src/server/sources/slimemold";
import type { ModelsResponse } from "../../src/shared/api";

const NOW = 1798605000_000;

const profile = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
  profile: "example-low",
  level: "low",
  provider: "alpha",
  model: "example-model-1",
  effort: "medium",
  score: 41.5,
  cost_per_task_usd: 0.12,
  beaten_by: {
    model: "example-model-2",
    effort: "low",
    score: 44,
    cost_per_task_usd: 0.09,
  },
  ...over,
});

const validDocument = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
  schema_version: 1,
  status: "ok",
  problem: null,
  source: { name: "Example Index", url: "https://example.com/" },
  fetched_at: 1798600000,
  index_version: "1.0",
  profiles: [profile()],
  ...over,
});

describe("parseModels", () => {
  test("reads the document and ignores unknown fields", () => {
    const parsed = parseModels(
      validDocument({ extra: 1, profiles: [profile({ extra_field: true })] }),
    );
    expect(parsed).toEqual({
      snapshot: {
        status: "ok",
        problem: null,
        source: { name: "Example Index", url: "https://example.com/" },
        fetchedAt: 1798600000,
        indexVersion: "1.0",
        profiles: [
          {
            profile: "example-low",
            level: "low",
            provider: "alpha",
            model: "example-model-1",
            effort: "medium",
            score: 41.5,
            costPerTaskUsd: 0.12,
            beatenBy: {
              model: "example-model-2",
              effort: "low",
              score: 44,
              costPerTaskUsd: 0.09,
            },
          },
        ],
      },
      warnings: [],
    });
  });

  test.each(["ok", "off", "unread", "example-status"])("passes the status %s through", (status) => {
    expect(parseModels(validDocument({ status })).snapshot.status).toBe(status);
  });

  test("keeps null values apart from a real 0", () => {
    const { snapshot, warnings } = parseModels(
      validDocument({
        source: null,
        fetched_at: null,
        index_version: null,
        profiles: [
          profile({ effort: null, score: null, cost_per_task_usd: null, beaten_by: null }),
          profile({ score: 0, cost_per_task_usd: 0 }),
          profile({ level: null, provider: null }),
        ],
      }),
    );
    expect(warnings).toEqual([]);
    expect(snapshot).toMatchObject({ source: null, fetchedAt: null, indexVersion: null });
    expect(snapshot.profiles).toMatchObject([
      { effort: null, score: null, costPerTaskUsd: null, beatenBy: null },
      { score: 0, costPerTaskUsd: 0 },
      { level: null, provider: null },
    ]);
  });

  test("drops malformed profiles with a warning and keeps the others", () => {
    const { snapshot, warnings } = parseModels(
      validDocument({
        profiles: [
          profile({ score: "high" }),
          profile({ provider: null }),
          "example",
          profile({ profile: "example-good" }),
        ],
      }),
    );
    expect(snapshot.profiles.map((p) => p.profile)).toEqual(["example-good"]);
    expect(warnings).toEqual(["3 slimemold records skipped"]);
  });

  test.each([2, undefined])("refuses schema_version %s", (schema_version) => {
    expect(() => parseModels(validDocument({ schema_version }))).toThrow(
      /unsupported schema_version/,
    );
  });
});

describe("/api/models", () => {
  const ask = async (section: string, slimemold: Runner, times = 1): Promise<ModelsResponse> => {
    const unused: Runner = () => Promise.reject(new Error("unexpected command"));
    const app = createApp({
      config: parseConfig(
        `allowed_logins = ["you@example.com"]\n[recent]\ngroup = "crew"\n${section}`,
        "/opt/example",
      ),
      runners: {
        bellhop: unused,
        hooklinesinker: unused,
        callboard: unused,
        ringleader: unused,
        slimemold,
      },
      now: () => NOW,
      log: () => {},
      homeDir: "/opt/example",
      peerAddress: () => "127.0.0.1",
      webRoot: null,
      pageToken: "example-token",
      timeZone: "UTC",
    });
    const request = () =>
      app.request("/api/models", {
        headers: { Host: "127.0.0.1:7480", "Tailscale-User-Login": "you@example.com" },
      });
    for (let i = 1; i < times; i++) await request();
    const response = await request();
    expect(response.status).toBe(200);
    return (await response.json()) as ModelsResponse;
  };
  const printing = (stdout: string, exitCode = 0, stderr = "") =>
    vi.fn<Runner>(async () => ({ stdout, stderr, exitCode }));

  test.each([
    ["by default", ""],
    ["with enabled = false", "[models]\nenabled = false\n"],
  ])("never runs the command %s", async (_name, section) => {
    const runner = printing(JSON.stringify(validDocument()));
    expect(await ask(section, runner)).toEqual({
      serverTime: new Date(NOW).toISOString(),
      off: true,
    });
    expect(runner).not.toHaveBeenCalled();
  });

  test("answers two requests from one run of the command when enabled", async () => {
    const runner = printing(JSON.stringify(validDocument()));
    expect(await ask("[models]\nenabled = true\n", runner, 2)).toMatchObject({
      models: { ok: true, data: { profiles: [{ profile: "example-low" }] } },
    });
    expect(runner.mock.calls.map(([call]) => call.args)).toEqual([["models", "--json"]]);
  });

  test("a failing command is an error of this part", async () => {
    const runner = printing("", 1, "example failure");
    expect(await ask("[models]\nenabled = true\n", runner)).toMatchObject({
      models: {
        ok: false,
        error: {
          source: "slimemold",
          command: "slimemold models --json",
          message: expect.stringContaining("example failure"),
        },
      },
    });
  });
});
