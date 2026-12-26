import { describe, expect, test, vi } from "vitest";
import { createApp } from "../../src/server/app";
import { parseConfig } from "../../src/server/config";
import type { Feeds } from "../../src/server/feeds";
import { standardsResponse } from "../../src/server/routes";
import type { Runner } from "../../src/server/run";
import { parseStandards } from "../../src/server/sources/slimemold";
import type { SourceName } from "../../src/shared/api";

const BASE_TOML = `
allowed_logins = ["you@example.com"]
[recent]
group = "crew"
`;

function validDocument(over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    schema_version: 1,
    generated_at: 1798308000,
    stale_after_days: 8,
    checked_at: 1798307000,
    standards: [
      {
        id: "example-ci",
        title: "CI",
        kinds: ["all"],
        description: "Runs checks on pull requests.",
        judged: false,
        extra_field: "ignored",
      },
      {
        id: "example-docs",
        title: "Docs",
        kinds: ["python"],
        description: "Has a README.",
        judged: true,
      },
    ],
    projects: [
      {
        name: "alpha",
        repo: "example-org/example-alpha",
        owner: "example-lead",
        kinds: ["all", "python"],
        extra_project_field: 42,
        results: [
          {
            standard: "example-ci",
            status: "follows",
            checked_at: 1798307000,
            detail: null,
            reason: null,
            extra_result_field: true,
          },
          {
            standard: "example-docs",
            status: "exception",
            checked_at: 1798306000,
            detail: "Docs live in parent repo.",
            reason: "Helper package documented with parent.",
          },
        ],
      },
    ],
    problems: [],
    unknown_top_level: "ignored",
    ...over,
  };
}

function makeApp(enabled: boolean, slimemoldRunner: Runner) {
  const unused: Runner = vi.fn(async () => {
    throw new Error("unexpected command");
  });
  const runners: Record<SourceName, Runner> = {
    bellhop: unused,
    hooklinesinker: unused,
    callboard: unused,
    ringleader: unused,
    slimemold: slimemoldRunner,
  };
  const config = parseConfig(
    `${BASE_TOML}\n[standards]\nenabled = ${enabled ? "true" : "false"}\n`,
    "/Users/example",
  );
  return createApp({
    config,
    runners,
    now: () => 1798308000_000,
    log: () => {},
    homeDir: "/Users/example",
    peerAddress: () => "127.0.0.1",
    webRoot: null,
    pageToken: "example-token",
    timeZone: "UTC",
  });
}

describe("standards parser and config", () => {
  test("parses the contract and ignores unknown fields", () => {
    const parsed = parseStandards(validDocument());
    expect(parsed.warnings).toEqual([]);
    expect(parsed.snapshot).toEqual({
      generatedAt: 1798308000,
      staleAfterDays: 8,
      checkedAt: 1798307000,
      standards: [
        {
          id: "example-ci",
          title: "CI",
          kinds: ["all"],
          description: "Runs checks on pull requests.",
          judged: false,
        },
        {
          id: "example-docs",
          title: "Docs",
          kinds: ["python"],
          description: "Has a README.",
          judged: true,
        },
      ],
      projects: [
        {
          name: "alpha",
          repo: "example-org/example-alpha",
          owner: "example-lead",
          kinds: ["all", "python"],
          results: [
            {
              standard: "example-ci",
              status: "follows",
              checkedAt: 1798307000,
              detail: null,
              reason: null,
            },
            {
              standard: "example-docs",
              status: "exception",
              checkedAt: 1798306000,
              detail: "Docs live in parent repo.",
              reason: "Helper package documented with parent.",
            },
          ],
        },
      ],
      problems: [],
    });
  });

  test("refuses an unknown schema_version", () => {
    expect(() => parseStandards(validDocument({ schema_version: 2 }))).toThrow(
      /unsupported schema_version 2/,
    );
    expect(() => parseStandards(validDocument({ schema_version: undefined }))).toThrow(
      /unsupported schema_version/,
    );
  });

  test("parses no-configuration empty document", () => {
    const parsed = parseStandards(
      validDocument({
        checked_at: null,
        standards: [],
        projects: [],
        problems: ["No standards configured."],
      }),
    );
    expect(parsed.snapshot.standards).toEqual([]);
    expect(parsed.snapshot.projects).toEqual([]);
    expect(parsed.snapshot.checkedAt).toBeNull();
    expect(parsed.snapshot.problems).toEqual(["No standards configured."]);
  });

  test("[standards] enabled defaults to false and accepts true", () => {
    expect(parseConfig(BASE_TOML, "/Users/example").standards.enabled).toBe(false);
    expect(
      parseConfig(`${BASE_TOML}\n[standards]\nenabled = true\n`, "/Users/example").standards
        .enabled,
    ).toBe(true);
  });
});

describe("standards route", () => {
  test("never spawns slimemold when [standards] enabled = false", async () => {
    const runner = vi.fn<Runner>(async () => ({
      stdout: JSON.stringify(validDocument()),
      stderr: "",
      exitCode: 0,
    }));
    const app = makeApp(false, runner);
    const res = await app.request("/api/standards", {
      headers: { Host: "127.0.0.1:7480", "Tailscale-User-Login": "you@example.com" },
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      serverTime: new Date(1798308000_000).toISOString(),
      off: true,
    });
    expect(runner).not.toHaveBeenCalled();
  });

  test("runs slimemold standards --json when enabled and returns the snapshot", async () => {
    const runner = vi.fn<Runner>(async () => ({
      stdout: JSON.stringify(validDocument()),
      stderr: "",
      exitCode: 0,
    }));
    const app = makeApp(true, runner);
    const res = await app.request("/api/standards", {
      headers: { Host: "127.0.0.1:7480", "Tailscale-User-Login": "you@example.com" },
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      standards: { ok: boolean; data?: { projects: { name: string }[] } };
    };
    expect(body.standards.ok).toBe(true);
    expect(body.standards.data?.projects.map((p) => p.name)).toEqual(["alpha"]);
    expect(runner).toHaveBeenCalledWith(
      expect.objectContaining({ executable: "slimemold", args: ["standards", "--json"] }),
    );
  });

  test("returns a SourceError when schema_version is unknown", async () => {
    const runner = vi.fn<Runner>(async () => ({
      stdout: JSON.stringify(validDocument({ schema_version: 99 })),
      stderr: "",
      exitCode: 0,
    }));
    const app = makeApp(true, runner);
    const res = await app.request("/api/standards", {
      headers: { Host: "127.0.0.1:7480", "Tailscale-User-Login": "you@example.com" },
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      standards: { ok: boolean; error?: { source: string; command: string; message: string } };
    };
    expect(body.standards.ok).toBe(false);
    expect(body.standards.error).toMatchObject({
      source: "slimemold",
      command: "slimemold standards --json",
    });
    expect(body.standards.error?.message).toContain("unsupported schema_version 99");
  });

  test("standardsResponse skips feeds when disabled", async () => {
    const standards = vi.fn();
    const res = await standardsResponse({ standards } as unknown as Feeds, false, () => 0);
    expect(res).toEqual({ serverTime: "1970-01-01T00:00:00.000Z", off: true });
    expect(standards).not.toHaveBeenCalled();
  });
});
