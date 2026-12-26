import { describe, expect, test } from "vitest";
import { runInvocation } from "../../../src/server/sources/common";
import { limits, parseLimits } from "../../../src/server/sources/ringleader";
import { limitsDocument } from "../../limits-document";
import { fakeRunner, ok } from "../fixture";

const homeDir = "/opt/example/home";
const ctx = { executable: "rl", homeDir };

describe("parseLimits", () => {
  const [claude, codex] = limitsDocument.results;
  if (!claude?.data || !codex) throw new Error("missing example results");

  test("keeps the label and windows and drops every other account field", () => {
    expect(parseLimits(limitsDocument)).toEqual({
      records: [
        {
          label: "Claude Code",
          provider: "claude",
          status: "ok",
          stale: false,
          fetchedAt: "2026-12-10T22:25:00+00:00",
          windows: [
            {
              key: "five_hour",
              label: "5-hour",
              usedPercent: 42.5,
              durationMinutes: 300,
              resetsAt: "2026-12-11T01:00:00+00:00",
            },
          ],
        },
        {
          label: "Codex",
          provider: "codex",
          status: "not_configured",
          stale: false,
          fetchedAt: null,
          windows: [],
        },
      ],
      warnings: [],
    });
  });

  test("a bad window or result is skipped with a warning", () => {
    const windows = [...claude.data.windows, { key: "broken" }];
    const parsed = parseLimits({
      ...limitsDocument,
      results: [{ ...claude, data: { windows } }, { provider: "droid" }],
    });
    expect(parsed.records.map((account) => account.windows.length)).toEqual([1]);
    expect(parsed.warnings).toEqual([
      "1 ringleader records skipped",
      "1 ringleader records skipped",
    ]);
  });

  test("an unsupported version rejects", () => {
    expect(() => parseLimits({ ...limitsDocument, version: 2 })).toThrow(
      "unsupported ringleader version: 2",
    );
  });
});
describe("invocations", () => {
  const stripped = {
    CLAUDE_CONFIG_DIR: undefined,
    CODEX_HOME: undefined,
    PI_CODING_AGENT_DIR: undefined,
    SESSION_TRACKER_PROJECTS_DIR: undefined,
    CODEX_SESSIONS_DIR: undefined,
    PI_SESSIONS_DIR: undefined,
  };

  test("limits runs once with the stripped environment", async () => {
    const { runner, calls } = fakeRunner(() => ok(JSON.stringify(limitsDocument)));
    const parsed = await runInvocation(runner, ctx, limits);
    expect(calls.map((c) => [c.args, c.env])).toStrictEqual([
      [["usage", "limits", "--json"], stripped],
    ]);
    expect(parsed.records).toHaveLength(2);
  });
});
