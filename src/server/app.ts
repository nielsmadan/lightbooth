import { readFile, stat } from "node:fs/promises";
import { extname, resolve, sep } from "node:path";
import { Hono } from "hono";
import type {
  ChatMessage,
  ClockWake,
  FleetResponse,
  GroupView,
  RecentResponse,
  Sourced,
  SourceError,
  SourceName,
  UsageResponse,
  UsageTotals,
} from "../shared/api";
import { type CacheResult, refreshingCache } from "./cache";
import { type Config, LOOPBACK_HOSTS } from "./config";
import { SourceFailure } from "./errors";
import {
  clockSources,
  findGroup,
  joinOtherSessions,
  joinStewards,
  joinUsage,
  sortHealth,
  sortQuotas,
  sortWakes,
  wakeFromHistory,
} from "./model";
import type { Runner } from "./run";
import { type BellhopAgent, fetchBellhopAgents, fetchBellhopSessions } from "./sources/bellhop";
import {
  type Conversation,
  fetchConversations,
  fetchHistory,
  type History,
} from "./sources/callboard";
import { commandLabel, type Parsed, type SourceContext } from "./sources/common";
import { fetchHlsDoctor, fetchHlsSessions } from "./sources/hooklinesinker";
import { fetchUsage, fetchWindows } from "./sources/ringleader";

const FLEET_TTL_MS = 15_000;
const RECENT_TTL_MS = 25_000;
const USAGE_TTL_MS = 270_000;
const HISTORY_TTL_MS = 300_000;
const FAILURE_TTL_MS = 10_000;

interface AppDeps {
  config: Config;
  runner: Runner;
  now: () => number;
  webRoot: string | null;
  log: (line: string) => void;
  homeDir: string;
}

interface Feed {
  source: SourceName;
  command: string;
  label?: string;
}

interface Fetched<T> {
  feed: Feed;
  result: CacheResult<T>;
}

type Get<T> = () => Promise<CacheResult<T>>;

interface WithWarnings {
  warnings: string[];
}

function toSourceError(error: unknown, feed: Feed): SourceError {
  if (error instanceof SourceFailure) return error.toSourceError();
  return {
    source: feed.source,
    command: feed.command,
    message: error instanceof Error ? error.message : String(error),
  };
}

const iso = (ms: number): string => new Date(ms).toISOString();

function failedPart(error: SourceError, at: number, warnings: string[]): Sourced<never> {
  return { ok: false, error, fetchedAt: iso(at), warnings: [...new Set(warnings)] };
}

function sourced<R extends readonly WithWarnings[], O extends readonly WithWarnings[], D>(
  required: { [K in keyof R]: Fetched<R[K]> },
  optional: { [K in keyof O]: Fetched<O[K]> },
  build: (required: R, optional: { [K in keyof O]: O[K] | null }) => D,
): Sourced<D> {
  const req = required as readonly Fetched<WithWarnings>[];
  const opt = optional as readonly Fetched<WithWarnings>[];
  const reqWarnings = req.flatMap((f) => (f.result.ok ? f.result.value.warnings : []));
  const failure = req.find((f) => !f.result.ok);
  if (failure && !failure.result.ok) {
    return failedPart(
      toSourceError(failure.result.error, failure.feed),
      failure.result.loadedAt,
      reqWarnings,
    );
  }
  const goods = req.flatMap((f) => (f.result.ok ? [{ feed: f.feed, ...f.result }] : []));
  const stale = goods.find((g) => g.staleError !== null);
  const optWarnings = opt.flatMap((f) => {
    if (!f.result.ok) {
      return [
        `${f.feed.label ?? f.feed.source} unavailable: ${toSourceError(f.result.error, f.feed).message}`,
      ];
    }
    if (f.result.staleError === null) return f.result.value.warnings;
    const message = toSourceError(f.result.staleError, f.feed).message;
    return [`${f.feed.label ?? f.feed.source} stale: ${message}`, ...f.result.value.warnings];
  });
  const data = build(
    goods.map((g) => g.value) as unknown as R,
    opt.map((f) => (f.result.ok ? f.result.value : null)) as unknown as {
      [K in keyof O]: O[K] | null;
    },
  );
  return {
    ok: true,
    data,
    fetchedAt: iso(Math.min(...goods.map((g) => g.loadedAt))),
    warnings: [...new Set([...reqWarnings, ...optWarnings])],
    stale: stale ? toSourceError(stale.staleError, stale.feed) : null,
  };
}

function transitionLogger(
  feed: Feed,
  log: (line: string) => void,
): (result: CacheResult<unknown>) => void {
  let failing = false;
  return (result) => {
    const error = result.ok ? result.staleError : result.error;
    if ((error !== null) === failing) return;
    failing = error !== null;
    if (error === null) {
      log(`source recovered: ${feed.command}`);
      return;
    }
    const failure = error instanceof SourceFailure ? error : null;
    const exit = failure?.exitCode != null ? ` (exit ${failure.exitCode})` : "";
    log(
      `source failed: ${failure?.command ?? feed.command}${exit}: ${toSourceError(error, feed).message}`,
    );
  };
}

interface HistoryEntry {
  seq: number;
  get: Get<History>;
  lastGood: { value: History; loadedAt: number } | null;
  observe: (result: CacheResult<unknown>) => void;
}

function historyCache(deps: {
  ctx: SourceContext;
  runner: Runner;
  now: () => number;
  log: (line: string) => void;
}): {
  get: (conversationId: string, seq: number) => Promise<Fetched<History>>;
  retain: (conversationIds: readonly string[]) => void;
} {
  const entries = new Map<string, HistoryEntry>();

  const retain = (conversationIds: readonly string[]): void => {
    const keep = new Set(conversationIds);
    for (const id of entries.keys()) if (!keep.has(id)) entries.delete(id);
  };

  const get = async (conversationId: string, seq: number): Promise<Fetched<History>> => {
    const feed: Feed = {
      source: "callboard",
      command: commandLabel(deps.ctx, ["admin", "history", conversationId]),
    };
    const previous = entries.get(conversationId);
    const entry: HistoryEntry =
      previous?.seq === seq
        ? previous
        : {
            seq,
            lastGood: previous?.lastGood ?? null,
            observe: previous?.observe ?? transitionLogger(feed, deps.log),
            get: refreshingCache({
              ttlMs: HISTORY_TTL_MS,
              failureTtlMs: FAILURE_TTL_MS,
              now: deps.now,
              load: () => fetchHistory(deps.runner, deps.ctx, conversationId),
            }),
          };
    entries.set(conversationId, entry);
    const result = await entry.get();
    entry.observe(result);
    if (result.ok && result.staleError === null) {
      entry.lastGood = { value: result.value, loadedAt: result.loadedAt };
    }
    if (!result.ok && entry.lastGood) {
      return { feed, result: { ok: true, ...entry.lastGood, staleError: result.error } };
    }
    return { feed, result };
  };

  return { get, retain };
}

function hostAllowed(hostHeader: string, allowedHosts: readonly string[]): boolean {
  const host = hostHeader.trim().toLowerCase();
  const hostname = host.startsWith("[")
    ? host.slice(1, host.indexOf("]"))
    : host.replace(/:\d*$/, "");
  if (LOOPBACK_HOSTS.includes(hostname)) return true;
  return allowedHosts.some((pattern) =>
    pattern.startsWith("*.")
      ? hostname.endsWith(pattern.slice(1)) && hostname.length > pattern.length - 1
      : hostname === pattern,
  );
}

const CONTENT_TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".map": "application/json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".txt": "text/plain; charset=utf-8",
};

function staticPath(webRoot: string, rawPath: string): string | null {
  if (/%(2e|2f|5c|00)/i.test(rawPath) || rawPath.includes("\\")) return null;
  let decoded: string;
  try {
    decoded = decodeURIComponent(rawPath);
  } catch {
    return null;
  }
  if (decoded.split("/").some((segment) => segment === "..")) return null;
  const root = resolve(webRoot);
  const target = resolve(root, `.${decoded === "/" ? "/index.html" : decoded}`);
  return target.startsWith(root + sep) ? target : null;
}

export function createApp(deps: AppDeps): Hono {
  const { config, runner, now, log, homeDir } = deps;
  const ctx = (command: string): SourceContext => ({ command, homeDir });
  const feed = (source: SourceName, command: string, args: readonly string[]): Feed => ({
    source,
    command: commandLabel(ctx(command), args),
  });
  const cached = <T>(f: Feed, ttlMs: number, load: () => Promise<T>) => {
    const get = refreshingCache({ ttlMs, failureTtlMs: FAILURE_TTL_MS, now, load });
    const observe = transitionLogger(f, log);
    return async (): Promise<Fetched<T>> => {
      const result = await get();
      observe(result);
      return { feed: f, result };
    };
  };

  const { bellhop, hooklinesinker, callboard, rl } = config.commands;
  const agents = cached(feed("bellhop", bellhop, ["agents", "--json"]), FLEET_TTL_MS, () =>
    fetchBellhopAgents(runner, ctx(bellhop)),
  );
  const bellhopSessions = cached(
    feed("bellhop", bellhop, ["sessions", "--json"]),
    FLEET_TTL_MS,
    () => fetchBellhopSessions(runner, ctx(bellhop)),
  );
  const hlsSessions = cached(
    feed("hooklinesinker", hooklinesinker, ["sessions", "--json"]),
    FLEET_TTL_MS,
    () => fetchHlsSessions(runner, ctx(hooklinesinker)),
  );
  const hlsDoctor = cached(
    feed("hooklinesinker", hooklinesinker, ["doctor", "--json"]),
    FLEET_TTL_MS,
    () => fetchHlsDoctor(runner, ctx(hooklinesinker)),
  );
  const conversationsFeed = feed("callboard", callboard, ["admin", "conversations", "--json"]);
  const conversations = cached(conversationsFeed, RECENT_TTL_MS, () =>
    fetchConversations(runner, ctx(callboard)),
  );
  const history = historyCache({ ctx: ctx(callboard), runner, now, log });
  const usage = cached(
    feed("ringleader", rl, ["usage", "--by", "source", "--json"]),
    USAGE_TTL_MS,
    async () => {
      const at = now();
      const runs = await fetchUsage(runner, ctx(rl), {
        homes: config.usageHomes,
        days: config.usageDays,
        now: at,
      });
      return {
        data: joinUsage(runs, { now: at, days: config.usageDays, homeDir }),
        warnings: runs.flatMap((r) => r.warnings),
      } satisfies { data: UsageTotals; warnings: string[] };
    },
  );
  const windows = cached(feed("ringleader", rl, ["usage", "windows", "--json"]), USAGE_TTL_MS, () =>
    fetchWindows(runner, ctx(rl)),
  );

  const groupPart = async (convs: Fetched<Parsed<Conversation>>): Promise<Sourced<GroupView>> => {
    if (!convs.result.ok) {
      return failedPart(toSourceError(convs.result.error, convs.feed), convs.result.loadedAt, []);
    }
    const group = findGroup(convs.result.value.records, config.group);
    if (group === null) {
      return failedPart(
        { ...conversationsFeed, message: `group not found: ${config.group}` },
        convs.result.loadedAt,
        convs.result.value.warnings,
      );
    }
    const view = (messages: ChatMessage[]): GroupView => ({
      id: group.id,
      name: group.name ?? config.group,
      members: group.members,
      messages,
    });
    if (group.last === null) return sourced([convs] as const, [], () => view([]));
    const messages = await history.get(group.id, group.last.seq);
    return sourced([convs, messages] as const, [], ([, h]) => view(h.records));
  };

  const clockPart = async (
    convs: Fetched<Parsed<Conversation>>,
    agentList: Fetched<Parsed<BellhopAgent>>,
    clockHandle: string,
  ): Promise<Sourced<ClockWake[]>> => {
    if (!convs.result.ok || !agentList.result.ok) {
      return sourced([convs, agentList] as const, [], () => []);
    }
    const sources = clockSources(
      convs.result.value.records,
      clockHandle,
      agentList.result.value.records.map((a) => a.agent),
    );
    const fromLast = sources.flatMap((s) => (s.kind === "wake" ? [s.wake] : []));
    const toFetch = sources.flatMap((s) => (s.kind === "history" ? [s] : []));
    const histories = await Promise.all(
      toFetch.map(async (s) => {
        const h = await history.get(s.conversationId, s.seq);
        return { ...h, feed: { ...h.feed, label: `callboard history for ${s.steward}` } };
      }),
    );
    return sourced([convs, agentList] as const, histories, (_, fetched) =>
      sortWakes([
        ...fromLast,
        ...toFetch.flatMap((s, i) => {
          const wake = wakeFromHistory(s.steward, fetched[i]?.records ?? [], clockHandle);
          return wake ? [wake] : [];
        }),
      ]),
    );
  };

  const app = new Hono();

  app.use(async (c, next) => {
    const host = c.req.header("host") ?? new URL(c.req.url).host;
    if (!hostAllowed(host, config.allowedHosts)) return c.text("forbidden: host not allowed", 403);
    const login = c.req.header("tailscale-user-login")?.trim().toLowerCase();
    if (!login || !config.allowedLogins.includes(login)) {
      return c.text("forbidden: login not allowed", 403);
    }
    await next();
  });

  app.get("/api/fleet", async (c) => {
    const [a, bs, hs, doc] = await Promise.all([
      agents(),
      bellhopSessions(),
      hlsSessions(),
      hlsDoctor(),
    ]);
    const body: FleetResponse = {
      serverTime: iso(now()),
      stewards: sourced([a] as const, [hs, bs] as const, ([ag], [h, b]) =>
        joinStewards(ag.records, h?.records ?? null, b?.records ?? null),
      ),
      otherSessions: sourced([hs] as const, [a, bs] as const, ([h], [ag, b]) =>
        joinOtherSessions(h.records, ag?.records ?? null, b?.records ?? null),
      ),
      health: sourced([doc] as const, [], ([d]) => sortHealth(d.records)),
    };
    return c.json(body);
  });

  app.get("/api/recent", async (c) => {
    const clockHandle = config.clockHandle;
    const [convs, agentList] = await Promise.all([
      conversations(),
      clockHandle === null ? null : agents(),
    ]);
    if (convs.result.ok) history.retain(convs.result.value.records.map((c) => c.id));
    const serverNow = now();
    const [group, clock] = await Promise.all([
      groupPart(convs),
      clockHandle === null || agentList === null
        ? ({
            ok: true,
            data: [],
            fetchedAt: iso(serverNow),
            warnings: [],
            stale: null,
          } satisfies Sourced<ClockWake[]>)
        : clockPart(convs, agentList, clockHandle),
    ]);
    const body: RecentResponse = { serverTime: iso(serverNow), group, clock };
    return c.json(body);
  });

  app.get("/api/usage", async (c) => {
    const [totals, quotas] = await Promise.all([usage(), windows()]);
    const body: UsageResponse = {
      serverTime: iso(now()),
      totals: sourced([totals] as const, [], ([t]) => t.data),
      quotas: sourced([quotas] as const, [], ([q]) => sortQuotas(q.records)),
    };
    return c.json(body);
  });

  app.all("/api/*", (c) => c.json({ error: "not found" }, 404));

  app.get("*", async (c) => {
    if (deps.webRoot === null) return c.text("not found", 404);
    const path = staticPath(deps.webRoot, new URL(c.req.url).pathname);
    if (path === null) return c.text("not found", 404);
    const info = await stat(path).catch(() => null);
    if (!info?.isFile()) return c.text("not found", 404);
    const type = CONTENT_TYPES[extname(path)] ?? "application/octet-stream";
    const hashed = path.startsWith(resolve(deps.webRoot, "assets") + sep);
    return c.body(new Uint8Array(await readFile(path)), 200, {
      "Content-Type": type,
      "Cache-Control": hashed ? "private, max-age=31536000, immutable" : "no-cache",
    });
  });

  return app;
}
