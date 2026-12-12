#!/usr/bin/env node
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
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
} from "./fixture-keys.mjs";

const USAGE =
  "usage: scrub-fixture.mjs --out DIR [--map REAL=PLACEHOLDER]... RAW.json...\n" +
  "Rewrites raw CLI captures into public-safe fixtures. Files share one name mapping,\n" +
  "so pass them in a stable order (the first agent seen becomes alpha).";

const HANDLE_KEYS = new Set([
  "agent",
  "members",
  "sender",
  "created_by",
  "aliases",
  "name",
  "target",
]);
const ID_KEYS = new Set(["id", "conversation_id", "parent_id", "trigger_id", "last_trigger_id"]);
const HANDLE_NAMES = ["alpha", "beta", "gamma", "delta"];

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MESSAGE_ID = /^cb_[0-9a-f]+$/;
const BELLHOP_MESSAGE_ID = /^bh_[0-9a-f]+$/;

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

  const isNamedCheck = (parent) =>
    parent !== null &&
    ((typeof parent.ok === "boolean" && "detail" in parent) ||
      typeof parent.pass === "boolean" ||
      typeof parent.healthy === "boolean");

  const isFinding = (parent) => parent !== null && typeof parent.launch_id === "string";

  const triggerId = (value) => {
    const match = TRIGGER_IDS.map((pattern) => pattern.exec(value)).find((m) => m !== null);
    return match ? `${match[1]}:${handle(match[2])}__${match[3]}` : null;
  };

  const scrubString = (value, key, parent) => {
    if (TIMESTAMP.test(value) || DAY.test(value)) return value;
    if (key !== null && HARNESS_KEYS.has(key) && HARNESSES.has(value)) return value;
    if (key !== null && ENUM_KEYS.has(key)) return value;
    if (key === "name" && isNamedCheck(parent)) return value;
    if (key === "reason" && isFinding(parent) && LEFTOVER_REASONS.has(value)) return value;
    if (key === "version" && VERSION.test(value)) return value;
    if (EVENT_ID.test(value)) return value;
    const trigger = triggerId(value);
    if (trigger !== null) return trigger;
    if (UUID.test(value)) return assign("session", value, (n) => `sess-${pad(n)}`);
    if (MESSAGE_ID.test(value)) return assign("message", value, (n) => `cb_example_${pad(n)}`);
    if (BELLHOP_MESSAGE_ID.test(value)) {
      return assign("bellhop", value, (n) => `bh_example_${pad(n)}`);
    }
    if (key === "run_id") return assign("run", value, (n) => `example-run-${pad(n)}`);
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
