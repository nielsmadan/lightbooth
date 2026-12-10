#!/usr/bin/env node
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";

const USAGE =
  "usage: scrub-fixture.mjs --out DIR [--map REAL=PLACEHOLDER]... RAW.json...\n" +
  "Rewrites raw CLI captures into public-safe fixtures. Files share one name mapping,\n" +
  "so pass them in a stable order (the first agent seen becomes alpha).";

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
const HARNESS_KEYS = new Set(["agent", "sources", "key"]);
const HARNESSES = new Set(["claude", "codex", "pi", "opencode", "droid", "devin", "cursor"]);
const HANDLE_KEYS = new Set(["agent", "members", "sender", "created_by", "aliases", "name"]);
const ID_KEYS = new Set(["id", "conversation_id", "parent_id"]);
const HANDLE_NAMES = ["alpha", "beta", "gamma", "delta"];

const TIMESTAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MESSAGE_ID = /^cb_[0-9a-f]+$/;

function parseArgs(argv) {
  const files = [];
  const map = new Map();
  let out = null;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--out") out = argv[++i];
    else if (arg === "--map") {
      const [real, placeholder] = (argv[++i] ?? "").split("=");
      if (!real || !placeholder) throw new Error(`bad --map value\n${USAGE}`);
      map.set(real, placeholder);
    } else if (arg === "--help" || arg === "-h") return { help: true };
    else files.push(arg);
  }
  if (!out || files.length === 0) throw new Error(USAGE);
  return { help: false, out, files, map };
}

function pad(n) {
  return String(n).padStart(4, "0");
}

function createScrubber(handleOverrides) {
  const tables = new Map();
  const assign = (category, value, make) => {
    if (!tables.has(category)) tables.set(category, new Map());
    const table = tables.get(category);
    if (!table.has(value)) table.set(value, make(table.size + 1));
    return table.get(value);
  };

  const handle = (value) =>
    handleOverrides.get(value) ??
    assign("handle", value, (n) => HANDLE_NAMES[n - 1] ?? `example-handle-${pad(n)}`);

  const isDoctorCheck = (parent) =>
    parent !== null && typeof parent.ok === "boolean" && "detail" in parent;

  const scrubString = (value, key, parent) => {
    if (TIMESTAMP.test(value) || DAY.test(value)) return value;
    if (key !== null && HARNESS_KEYS.has(key) && HARNESSES.has(value)) return value;
    if (key !== null && ENUM_KEYS.has(key)) return value;
    if (key === "name" && isDoctorCheck(parent)) return value;
    if (UUID.test(value)) return assign("session", value, (n) => `sess-${pad(n)}`);
    if (MESSAGE_ID.test(value)) return assign("message", value, (n) => `cb_example_${pad(n)}`);
    if (key !== null && HANDLE_KEYS.has(key)) return handle(value);
    if (key !== null && ID_KEYS.has(key)) {
      return assign("id", value, (n) => `example-id-${pad(n)}`);
    }
    if (value.startsWith("~/")) return assign("path", value, (n) => `~/example/path-${pad(n)}`);
    if (value.startsWith("/")) return assign("path", value, (n) => `/opt/example/path-${pad(n)}`);
    return assign("text", value, (n) => `text-${pad(n)}`);
  };

  const scrubKey = (k) =>
    KNOWN_KEYS.has(k) || ENUM_KEYS.has(k) || DAY.test(k)
      ? k
      : assign("key", k, (n) => `example-key-${pad(n)}`);

  const scrub = (value, key, parent) => {
    if (typeof value === "string") return scrubString(value, key, parent);
    if (Array.isArray(value)) return value.map((item) => scrub(item, key, parent));
    if (value !== null && typeof value === "object") {
      return Object.fromEntries(
        Object.entries(value).map(([k, v]) => [scrubKey(k), scrub(v, k, value)]),
      );
    }
    return value;
  };

  return (json) => scrub(json, null, null);
}

function main() {
  const { help, out, files, map } = parseArgs(process.argv.slice(2));
  if (help) {
    console.log(USAGE);
    return;
  }
  const scrub = createScrubber(map);
  mkdirSync(out, { recursive: true });
  for (const file of files) {
    const scrubbed = scrub(JSON.parse(readFileSync(file, "utf8")));
    const target = join(out, basename(file));
    writeFileSync(target, `${JSON.stringify(scrubbed, null, 2)}\n`);
    console.log(`wrote ${target}`);
  }
}

try {
  main();
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exit(2);
}
