import type {
  AccountLimits,
  ConfirmationFailure,
  ConfirmationResult,
  SourceName,
  WaitingAnswer,
  WaitingOutcome,
  WaitingRefreshAnswer,
} from "../shared/api";
import { type CacheResult, recencySet, refreshingCache, versionedCache } from "./cache";
import type { Config } from "./config";
import { SourceFailure } from "./errors";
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
import * as slimemold from "./sources/slimemold";

const FLEET_TTL_MS = 15_000;
const RECENT_TTL_MS = 25_000;
const USAGE_TTL_MS = 270_000;
const LIMITS_TTL_MS = 60_000;
const STANDARDS_TTL_MS = 300_000;
const MODELS_TTL_MS = 300_000;
const HISTORY_TTL_MS = 300_000;
const START_CHECK_TTL_MS = 15_000;
const CLOCK_TTL_MS = 30_000;
const CLOCK_HEALTH_TTL_MS = 60_000;
const SELFCHECK_TTL_MS = 300_000;
const KNOWN_TRIGGERS = 2_000;
const CACHED_LOG_PAGES = 50;
const CACHED_TRACES = 100;
const FAILURE_TTL_MS = 10_000;
const REVALIDATE_WAIT_MS = 2_000;

export type Get<T> = () => Promise<Fetched<T>>;

type GetKeyed<T> = (key: string) => Promise<Fetched<T>>;

export interface HistoryFeed {
  get(conversationId: string, seq: number): Promise<Fetched<callboard.History>>;
  retain(conversationIds: readonly string[]): void;
}

export interface WaitingCommands {
  list(): Promise<slimemold.SmWaiting | null>;
  answer(
    key: string,
    outcome: WaitingOutcome,
    text: string,
  ): Promise<ConfirmationResult | ConfirmationFailure>;
  snooze(key: string, until: string): Promise<WaitingAnswer>;
  unsnooze(key: string): Promise<WaitingAnswer>;
  refresh(): Promise<WaitingRefreshAnswer>;
}

export interface Feeds {
  agents: Get<Parsed<bellhop.BellhopAgent>>;
  bellhopSessions: Get<Parsed<bellhop.BellhopSession>>;
  hlsSessions: Get<Parsed<hooklinesinker.HlsSession>>;
  hlsDoctor: Get<Parsed<hooklinesinker.HlsCheck>>;
  conversations: Get<Parsed<callboard.Conversation>>;
  history: HistoryFeed;
  usage: Get<slimemold.SmUsageReport>;
  limits: Get<Parsed<AccountLimits>>;
  standards: Get<slimemold.SmStandards>;
  models: Get<slimemold.SmModels>;
  pulls: Get<slimemold.SmPulls>;
  work: Get<slimemold.SmWork>;
  clockHealth: Get<slimemold.SmHealth>;
  clockSelfCheck: Get<slimemold.SmSelfCheck>;
  startCheck: Get<slimemold.SmStartCheck>;
  clockStatus: Get<slimemold.SmStatus>;
  clockLog(before: string | null): Promise<Fetched<slimemold.SmLogPage>>;
  clockTrace(triggerId: string): Promise<Fetched<slimemold.SmTrace> | null>;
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

export function createFeeds(config: Config, deps: FeedDeps): Feeds & { waiting: WaitingCommands } {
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

  const cachedEntry = <T>(
    feed: () => Feed,
    ttlMs: number,
    load: () => Promise<T>,
  ): { get: Get<T>; last(): T | null; invalidate(): void } => {
    const entry = refreshingCache({
      ttlMs,
      failureTtlMs: FAILURE_TTL_MS,
      revalidateWaitMs: REVALIDATE_WAIT_MS,
      now,
      load,
    });
    const observe = transitionLogger(log);
    return {
      get: async () => {
        const result = await entry.get();
        const f = feed();
        observe(result, f);
        return { ...result, feed: f };
      },
      last: entry.last,
      invalidate: entry.invalidate,
    };
  };
  const cached = <T>(feed: () => Feed, ttlMs: number, load: () => Promise<T>): Get<T> =>
    cachedEntry(feed, ttlMs, load).get;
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

  const loadThen =
    <T extends WithWarnings>(invocation: Invocation<T>, loaded: (value: T) => void) =>
    async (): Promise<T> => {
      const value = await run(invocation);
      loaded(value);
      return value;
    };
  const keyedRun = <T extends WithWarnings>(
    invocationFor: (key: string) => Invocation<T>,
    ttlMs: number,
    limit: number,
    loaded: (value: T) => void,
  ): GetKeyed<T> => {
    const kept = recencySet(limit);
    const caches = versionedCache<T>({
      ttlMs,
      failureTtlMs: FAILURE_TTL_MS,
      revalidateWaitMs: REVALIDATE_WAIT_MS,
      now,
      load: (key) => loadThen(invocationFor(key), loaded)(),
      observer: (key) => {
        const observe = transitionLogger(log);
        return (result) => observe(result, feedOf(invocationFor(key)));
      },
    });
    return async (key) => {
      kept.touch(key);
      caches.retain(kept.keys());
      return { ...(await caches.get(key, 0)), feed: feedOf(invocationFor(key)) };
    };
  };

  const knownTriggers = recencySet(KNOWN_TRIGGERS);
  const remember = (ids: readonly (string | null)[]): void => {
    for (const id of ids) if (id !== null) knownTriggers.touch(id);
  };
  const rememberStatus = (status: slimemold.SmStatus): void =>
    remember([...status.triggers.map((t) => t.id), ...status.agents.map((a) => a.lastTriggerId)]);
  const rememberLog = (page: slimemold.SmLogPage): void =>
    remember(page.entries.map((e) => e.triggerId));

  const firstLogPage = slimemold.log(null);
  const clockLogFirst = cached(
    () => feedOf(firstLogPage),
    CLOCK_TTL_MS,
    loadThen(firstLogPage, rememberLog),
  );
  const clockLogBefore = keyedRun(slimemold.log, CLOCK_TTL_MS, CACHED_LOG_PAGES, rememberLog);
  const traces = keyedRun(slimemold.trace, CLOCK_TTL_MS, CACHED_TRACES, (trace) =>
    remember([trace.trigger.id]),
  );

  const pullsFeed = feedOf(slimemold.pulls);
  const pulls = cachedEntry(
    () => pullsFeed,
    CLOCK_TTL_MS,
    () => run(slimemold.pulls),
  );
  const workFeed = feedOf(slimemold.work);
  const work = cachedEntry(
    () => workFeed,
    CLOCK_TTL_MS,
    () => run(slimemold.work),
  );
  const changeWaiting = async <T>(
    invocation: Invocation<slimemold.SmWaitingAnswer<T>>,
  ): Promise<T> => {
    try {
      return (await run(invocation)).answer;
    } finally {
      work.invalidate();
    }
  };
  let refreshing: Promise<WaitingRefreshAnswer> | null = null;
  const refreshWaiting = (): Promise<WaitingRefreshAnswer> => {
    if (refreshing !== null) return refreshing;
    const pending = (async () => {
      try {
        return (await run(slimemold.refreshWaiting)).answer;
      } finally {
        refreshing = null;
        work.invalidate();
        pulls.invalidate();
      }
    })();
    refreshing = pending;
    return pending;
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
    usage: cachedRun(slimemold.usageReport, USAGE_TTL_MS),
    limits: cachedRun(ringleader.limits, LIMITS_TTL_MS),
    standards: cachedRun(slimemold.standards, STANDARDS_TTL_MS),
    models: cachedRun(slimemold.models, MODELS_TTL_MS),
    pulls: pulls.get,
    work: work.get,
    waiting: {
      list: async () => {
        const known = work.last();
        if (known) return known.waitingForMaintainer;
        const loaded = await work.get();
        return loaded.ok ? loaded.value.waitingForMaintainer : null;
      },
      answer: (key, outcome, text) => changeWaiting(slimemold.answer(key, outcome, text)),
      snooze: (key, until) => changeWaiting(slimemold.snooze(key, until)),
      unsnooze: (key) => changeWaiting(slimemold.unsnooze(key)),
      refresh: refreshWaiting,
    },
    clockHealth: cachedRun(slimemold.health, CLOCK_HEALTH_TTL_MS),
    clockSelfCheck: cachedRun(slimemold.selfcheck, SELFCHECK_TTL_MS),
    startCheck: cachedRun(slimemold.startCheck, START_CHECK_TTL_MS),
    clockStatus: cached(
      () => feedOf(slimemold.status),
      CLOCK_TTL_MS,
      loadThen(slimemold.status, rememberStatus),
    ),
    clockLog: (before) => (before === null ? clockLogFirst() : clockLogBefore(before)),
    clockTrace: async (triggerId) => {
      if (!knownTriggers.has(triggerId)) return null;
      knownTriggers.touch(triggerId);
      return traces(triggerId);
    },
  };
}
