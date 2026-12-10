import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, test } from "vitest";

const FIXTURES = resolve(import.meta.dirname, "fixtures");

const ENUM_KEYS = new Set([
  "phase",
  "state",
  "harness",
  "kind",
  "event",
  "status",
  "source",
  "provider",
  "by",
  "code",
  "plan_type",
]);
const HARNESS_KEYS = new Set(["agent", "sources", "key"]);
const HARNESSES = new Set(["claude", "codex", "pi", "opencode", "droid", "devin", "cursor"]);
const ENUM_TOKEN = /^[A-Za-z][A-Za-z0-9_-]{0,39}$/;
const KNOWN_KEYS = new Set([
  "id",
  "created_at",
  "members",
  "messages",
  "seq",
  "sender",
  "parent_id",
  "conversation_id",
  "body_truncated",
  "body",
  "attachments",
  "name",
  "agent",
  "sessions",
  "kind",
  "conversations",
  "subject",
  "project",
  "preview",
  "last",
  "first_seq",
  "description",
  "created_by",
  "archived",
  "aliases",
  "phase",
  "protocol",
  "cwd",
  "title",
  "harness",
  "detail",
  "session_id",
  "session",
  "observedAt",
  "checks",
  "process",
  "ok",
  "git",
  "event",
  "turns",
  "transcriptPath",
  "tmux",
  "terminal",
  "subagents",
  "startedAt",
  "running",
  "route",
  "remoteHost",
  "reason",
  "reachable",
  "pid",
  "pending",
  "observed_at",
  "host",
  "bindingId",
  "agents",
  "activity",
  "warnings",
  "status",
  "sources",
  "schema_version",
  "model",
  "effort",
  "rows",
  "permissionMode",
  "configured",
  "binding",
  "tokens",
  "terminalType",
  "sessionId",
  "records",
  "problems",
  "kittyPid",
  "kittyListenOn",
  "key",
  "state",
  "cause",
  "store",
  "repo",
  "message",
  "branch",
  "window_minutes",
  "weekly",
  "version",
  "used_percent",
  "resets_at",
  "plan_type",
  "more",
  "cost",
  "contextPercent",
  "as_of",
  "until",
  "total_tokens",
  "total_cost",
  "tool",
  "status_cursor",
  "since",
  "per_day",
  "exitCode",
  "exit_code",
  "error",
  "cursor",
  "cost_partial",
  "codex_expired",
  "codex",
  "code",
  "claude_expired",
  "claude",
  "by",
]);
const TIMESTAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const PLACEHOLDERS = [
  /^(alpha|beta|gamma|delta|crew|you@example\.com)$/,
  /^example-[a-z0-9-]+$/,
  /^sess-\d{4}$/,
  /^cb_example_\d{4}$/,
  /^text-\d{4}$/,
  /^\/opt\/example(\/[A-Za-z0-9._-]+)*$/,
  /^~\/example(\/[A-Za-z0-9._-]+)*$/,
];

type Json = string | number | boolean | null | Json[] | { [key: string]: Json };

function isDoctorCheck(parent: Json): boolean {
  return (
    typeof parent === "object" &&
    parent !== null &&
    !Array.isArray(parent) &&
    typeof parent.ok === "boolean" &&
    "detail" in parent
  );
}

function stringAllowed(value: string, key: string | null, parent: Json): boolean {
  if (TIMESTAMP.test(value) || DAY.test(value)) return true;
  if (key !== null && HARNESS_KEYS.has(key) && HARNESSES.has(value)) return true;
  if (PLACEHOLDERS.some((pattern) => pattern.test(value))) return true;
  if (key !== null && ENUM_KEYS.has(key)) return ENUM_TOKEN.test(value);
  return key === "name" && isDoctorCheck(parent) && ENUM_TOKEN.test(value);
}

function keyAllowed(key: string): boolean {
  return (
    KNOWN_KEYS.has(key) ||
    ENUM_KEYS.has(key) ||
    DAY.test(key) ||
    PLACEHOLDERS.some((pattern) => pattern.test(key))
  );
}

function offendingStrings(value: Json, key: string | null, parent: Json, path: string): string[] {
  if (typeof value === "string") {
    return stringAllowed(value, key, parent) ? [] : [`${path}: ${JSON.stringify(value)}`];
  }
  if (Array.isArray(value)) {
    return value.flatMap((item, i) => offendingStrings(item, key, parent, `${path}[${i}]`));
  }
  if (value !== null && typeof value === "object") {
    return Object.entries(value).flatMap(([k, v]) => [
      ...(keyAllowed(k) ? [] : [`${path ? `${path}.` : ""}${k}: key`]),
      ...offendingStrings(v, k, value, path ? `${path}.${k}` : k),
    ]);
  }
  return [];
}

const fixtureFiles = readdirSync(FIXTURES, { recursive: true, encoding: "utf8" }).filter((name) =>
  name.endsWith(".json"),
);

describe("fixture guard", () => {
  test("finds the fixtures", () => {
    expect(fixtureFiles).toContain("bellhop-agents.json");
  });

  test.each(fixtureFiles)("%s holds only placeholders, enums and timestamps", (name) => {
    const json = JSON.parse(readFileSync(join(FIXTURES, name), "utf8")) as Json;
    expect(offendingStrings(json, null, null, "")).toEqual([]);
  });

  test("flags a string that is not a placeholder", () => {
    const sample: Json = {
      agent: "somebody",
      checks: [{ name: "version", ok: true, detail: "/home/somebody/state" }],
    };
    expect(offendingStrings(sample, null, null, "")).toEqual([
      'agent: "somebody"',
      'checks[0].detail: "/home/somebody/state"',
    ]);
  });

  test("flags an object key that is not a known field", () => {
    const sample: Json = { sessions: { "my-laptop": { state: "idle" } }, agent: "claude" };
    expect(offendingStrings(sample, null, null, "")).toEqual(["sessions.my-laptop: key"]);
  });

  test("flags a hostname-shaped value under an enum key", () => {
    const sample: Json = { source: "box.tailnet-name.ts.net" };
    expect(offendingStrings(sample, null, null, "")).toEqual(['source: "box.tailnet-name.ts.net"']);
  });
});
