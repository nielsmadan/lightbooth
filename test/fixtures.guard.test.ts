import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, test } from "vitest";
import {
  DAY,
  ENUM_KEYS,
  EVENT_ID,
  HARNESS_KEYS,
  HARNESSES,
  KNOWN_KEYS,
  LEFTOVER_REASONS,
  TIMESTAMP,
  TRIGGER_IDS,
  VERSION,
} from "../scripts/fixture-keys.mjs";

const FIXTURES = resolve(import.meta.dirname, "fixtures");

const ENUM_TOKEN = /^[A-Za-z][A-Za-z0-9_-]{0,39}$/;
const HANDLE = /^(alpha|beta|gamma|delta|example-[a-z0-9-]+)$/;
const PLACEHOLDERS = [
  /^(alpha|beta|gamma|delta|crew|you@example\.com)$/,
  /^example-[a-z0-9-]+$/,
  /^sess-\d{4}$/,
  /^cb_example_\d{4}$/,
  /^bh_example_\d{4}$/,
  EVENT_ID,
  /^text-\d{4}$/,
  /^\/opt\/example(\/[A-Za-z0-9._-]+)*$/,
  /^~\/example(\/[A-Za-z0-9._-]+)*$/,
];

type Json = string | number | boolean | null | Json[] | { [key: string]: Json };

function isNamedCheck(parent: Json): boolean {
  if (typeof parent !== "object" || parent === null || Array.isArray(parent)) return false;
  return (
    (typeof parent.ok === "boolean" && "detail" in parent) ||
    typeof parent.pass === "boolean" ||
    typeof parent.healthy === "boolean"
  );
}

function isFinding(parent: Json): boolean {
  return (
    typeof parent === "object" &&
    parent !== null &&
    !Array.isArray(parent) &&
    typeof parent.launch_id === "string"
  );
}

function isPlaceholderTrigger(value: string): boolean {
  const match = TRIGGER_IDS.map((pattern) => pattern.exec(value)).find((m) => m !== null);
  return match?.[2] !== undefined && HANDLE.test(match[2]);
}

function stringAllowed(value: string, key: string | null, parent: Json): boolean {
  if (key === "repo" && /^example-[a-z-]+\/example-[a-z-]+$/.test(value)) return true;
  if (
    key === "url" &&
    /^https:\/\/github\.com\/example-[a-z-]+\/example-[a-z-]+\/pull\/\d+$/.test(value)
  )
    return true;
  if (key === "checks" && ["passing", "failing", "running", "none"].includes(value)) return true;
  if (TIMESTAMP.test(value) || DAY.test(value)) return true;
  if (key !== null && HARNESS_KEYS.has(key) && HARNESSES.has(value)) return true;
  if (key === "version" && VERSION.test(value)) return true;
  if (PLACEHOLDERS.some((pattern) => pattern.test(value))) return true;
  if (isPlaceholderTrigger(value)) return true;
  if (key === "reason" && isFinding(parent) && LEFTOVER_REASONS.has(value)) return true;
  if (key !== null && ENUM_KEYS.has(key)) return ENUM_TOKEN.test(value);
  return key === "name" && isNamedCheck(parent) && ENUM_TOKEN.test(value);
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

  test("flags a trigger id that embeds a real handle", () => {
    const sample: Json = {
      trigger_id: "slot:somebody__20261212-0440",
      last_trigger_id: "nudge:beta__1797054569-c767edd2",
    };
    expect(offendingStrings(sample, null, null, "")).toEqual([
      'trigger_id: "slot:somebody__20261212-0440"',
    ]);
  });

  test("flags a job or check name that is not enum-like", () => {
    const sample: Json = {
      jobs: [{ name: "clock-tick", healthy: true }],
      checks: [{ name: "/home/somebody", pass: false }],
    };
    expect(offendingStrings(sample, null, null, "")).toEqual(['checks[0].name: "/home/somebody"']);
  });

  test("keeps a known finding reason and flags a job reason or an unknown finding reason", () => {
    const sample: Json = {
      jobs: [{ name: "clock-tick", healthy: false, reason: "duplicate" }],
      findings: [
        { launch_id: "text-0001", reason: "duplicate" },
        { launch_id: "text-0002", reason: "somebody left it running" },
      ],
    };
    expect(offendingStrings(sample, null, null, "")).toEqual([
      'jobs[0].reason: "duplicate"',
      'findings[1].reason: "somebody left it running"',
    ]);
  });

  test("flags a hostname-shaped value under an enum key", () => {
    const sample: Json = { source: "box.tailnet-name.ts.net" };
    expect(offendingStrings(sample, null, null, "")).toEqual(['source: "box.tailnet-name.ts.net"']);
  });
});
