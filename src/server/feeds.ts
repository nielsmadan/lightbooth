import type { SourceName, UsageTotals } from "../shared/api";
import { type CacheResult, refreshingCache, versionedCache } from "./cache";
import type { Config } from "./config";
import { SourceFailure } from "./errors";
import { usageHomeView } from "./harness";
import { joinUsage } from "./model";
import type { Runner } from "./run";
import { type Feed, type Fetched, toSourceError, type WithWarnings } from "./sourced";
import * as bellhop from "./sources/bellhop";
import * as callboard from "./sources/callboard";
import {
  commandLabel,
  type Invocation,
  type Parsed,
  runInvocation,
  type SourceContext,
} from "./sources/common";
import * as hooklinesinker from "./sources/hooklinesinker";
import * as ringleader from "./sources/ringleader";
import { usageSince } from "./usage-window";

const FLEET_TTL_MS = 15_000;
const RECENT_TTL_MS = 25_000;
const USAGE_TTL_MS = 270_000;
const HISTORY_TTL_MS = 300_000;
const FAILURE_TTL_MS = 10_000;
const REVALIDATE_WAIT_MS = 2_000;

export type Get<T> = () => Promise<Fetched<T>>;

export interface HistoryFeed {
  get(conversationId: string, seq: number): Promise<Fetched<callboard.History>>;
  retain(conversationIds: readonly string[]): void;
}

export interface UsageFeed extends WithWarnings {
  data: UsageTotals;
}

export interface Feeds {
  agents: Get<Parsed<bellhop.BellhopAgent>>;
  bellhopSessions: Get<Parsed<bellhop.BellhopSession>>;
  hlsSessions: Get<Parsed<hooklinesinker.HlsSession>>;
  hlsDoctor: Get<Parsed<hooklinesinker.HlsCheck>>;
  conversations: Get<Parsed<callboard.Conversation>>;
  history: HistoryFeed;
  usage: Get<UsageFeed>;
  windows: Get<Parsed<ringleader.RlWindow>>;
}

export interface FeedDeps {
  runners: Record<SourceName, Runner>;
  now: () => number;
  log: (line: string) => void;
  homeDir: string;
}

function transitionLogger(
  log: (line: string) => void,
): (result: CacheResult<unknown>, feed: Feed) => void {
  let failing = false;
  return (result, feed) => {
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

export function createFeeds(config: Config, deps: FeedDeps): Feeds {
  const { runners, now, log, homeDir } = deps;
  const ctx = (source: SourceName): SourceContext => ({
    executable: config.commands[source],
    homeDir,
  });
  const feedOf = (invocation: Invocation<WithWarnings>): Feed => ({
    source: invocation.source,
    command: commandLabel(ctx(invocation.source), invocation.args),
  });
  const run = <T extends WithWarnings>(invocation: Invocation<T>): Promise<T> =>
    runInvocation(runners[invocation.source], ctx(invocation.source), invocation);

  const cached = <T>(feed: () => Feed, ttlMs: number, load: () => Promise<T>): Get<T> => {
    const get = refreshingCache({
      ttlMs,
      failureTtlMs: FAILURE_TTL_MS,
      revalidateWaitMs: REVALIDATE_WAIT_MS,
      now,
      load,
    });
    const observe = transitionLogger(log);
    return async () => {
      const result = await get();
      const f = feed();
      observe(result, f);
      return { ...result, feed: f };
    };
  };
  const cachedRun = <T extends WithWarnings>(invocation: Invocation<T>, ttlMs: number): Get<T> => {
    const feed = feedOf(invocation);
    return cached(
      () => feed,
      ttlMs,
      () => run(invocation),
    );
  };

  const historyFeed = (conversationId: string): Feed => feedOf(callboard.history(conversationId));
  const histories = versionedCache<callboard.History>({
    ttlMs: HISTORY_TTL_MS,
    failureTtlMs: FAILURE_TTL_MS,
    revalidateWaitMs: REVALIDATE_WAIT_MS,
    now,
    load: (conversationId) => run(callboard.history(conversationId)),
    observer: (conversationId) => {
      const observe = transitionLogger(log);
      return (result) => observe(result, historyFeed(conversationId));
    },
  });

  const since = (at: number): string => usageSince(at, config.usage.days);
  const loadUsage = async (): Promise<UsageFeed> => {
    const at = now();
    const runs = await Promise.all(ringleader.usageRuns(since(at), config.usage.homes).map(run));
    const homes = runs.map((r) => ({
      home: r.home && usageHomeView(r.home, homeDir),
      usage: r.usage,
    }));
    return {
      data: joinUsage(homes, { now: at, days: config.usage.days }),
      warnings: runs.flatMap((r) => r.warnings),
    };
  };

  return {
    agents: cachedRun(bellhop.agents, FLEET_TTL_MS),
    bellhopSessions: cachedRun(bellhop.sessions, FLEET_TTL_MS),
    hlsSessions: cachedRun(hooklinesinker.sessions, FLEET_TTL_MS),
    hlsDoctor: cachedRun(hooklinesinker.doctor, FLEET_TTL_MS),
    conversations: cachedRun(callboard.conversations, RECENT_TTL_MS),
    history: {
      get: async (conversationId, seq) => ({
        ...(await histories.get(conversationId, seq)),
        feed: historyFeed(conversationId),
      }),
      retain: histories.retain,
    },
    usage: cached(() => feedOf(ringleader.usage(since(now()), null)), USAGE_TTL_MS, loadUsage),
    windows: cachedRun(ringleader.windows, USAGE_TTL_MS),
  };
}
