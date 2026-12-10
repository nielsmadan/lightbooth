import type {
  ChatMessage,
  ClockWake,
  HealthCheck,
  QuotaWindow,
  SessionView,
  StewardView,
  UsageBySource,
  UsageDay,
  UsageTotals,
} from "../shared/api";
import type { UsageHome } from "./config";
import { replaceHome } from "./errors";
import type { BellhopAgent, BellhopSession } from "./sources/bellhop";
import type { Conversation } from "./sources/callboard";
import type { HlsCheck, HlsSession } from "./sources/hooklinesinker";
import { DAY_MS, dayKey, type UsageRunResult, usageSince } from "./sources/ringleader";

function byKey<T>(items: readonly T[], key: (item: T) => string): Map<string, T> {
  return new Map(items.map((item) => [key(item), item]));
}

function sessionFromHls(s: HlsSession): SessionView {
  return {
    id: s.id,
    harness: s.harness,
    title: s.title,
    phase: s.phase,
    lastEvent: s.event,
    observedAt: s.observedAt,
    startedAt: s.startedAt,
    model: s.model,
    effort: s.effort,
    turns: s.turns,
    subagents: s.subagents,
    repo: s.repo,
    branch: s.branch,
  };
}

function sessionFromBellhop(s: BellhopSession): SessionView {
  return {
    id: s.sessionId,
    harness: s.harness,
    title: s.title,
    phase: s.phase,
    lastEvent: null,
    observedAt: s.observedAt,
    startedAt: null,
    model: null,
    effort: null,
    turns: null,
    subagents: null,
    repo: null,
    branch: null,
  };
}

function sessionsById(
  hlsSessions: readonly HlsSession[] | null,
  bellhopSessions: readonly BellhopSession[] | null,
): Map<string, SessionView> {
  return new Map([
    ...(bellhopSessions ?? []).map((s) => [s.sessionId, sessionFromBellhop(s)] as const),
    ...(hlsSessions ?? []).map((s) => [s.id, sessionFromHls(s)] as const),
  ]);
}

export function joinStewards(
  agents: readonly BellhopAgent[],
  hlsSessions: readonly HlsSession[] | null,
  bellhopSessions: readonly BellhopSession[] | null,
): StewardView[] {
  const sessions = sessionsById(hlsSessions, bellhopSessions);
  const bellhop = byKey(bellhopSessions ?? [], (s) => s.sessionId);
  const views = agents.map((agent): StewardView => {
    const sessionId = agent.binding?.sessionId ?? null;
    const bellhopSession = sessionId === null ? undefined : bellhop.get(sessionId);
    const session = (sessionId === null ? undefined : sessions.get(sessionId)) ?? null;
    return {
      name: agent.agent,
      harness: agent.harness,
      configured: agent.configured,
      bindingState: agent.binding?.state ?? null,
      cause: agent.binding?.cause ?? null,
      detail: agent.binding?.detail ?? null,
      sessionId,
      session,
      reachable: bellhopSession?.reachable ?? null,
      pending: bellhopSession?.pending ?? null,
    };
  });
  return views.toSorted((a, b) => a.name.localeCompare(b.name));
}

function newestFirst(a: SessionView, b: SessionView): number {
  return Date.parse(b.observedAt) - Date.parse(a.observedAt) || a.id.localeCompare(b.id);
}

export function joinOtherSessions(
  hlsSessions: readonly HlsSession[],
  agents: readonly BellhopAgent[] | null,
  bellhopSessions: readonly BellhopSession[] | null,
): SessionView[] {
  const stewardIds = new Set(
    (agents ?? []).flatMap((agent) => (agent.binding?.sessionId ? [agent.binding.sessionId] : [])),
  );
  return [...sessionsById(hlsSessions, bellhopSessions).values()]
    .filter((s) => !stewardIds.has(s.id))
    .toSorted(newestFirst);
}

export function sortHealth(checks: readonly HlsCheck[]): HealthCheck[] {
  return checks
    .map((c) => ({ name: c.name, ok: c.ok, detail: c.detail }))
    .toSorted((a, b) => Number(a.ok) - Number(b.ok) || a.name.localeCompare(b.name));
}

export function findGroup(
  conversations: readonly Conversation[],
  name: string,
): Conversation | null {
  const groups = conversations.filter((c) => c.kind === "group" && c.name === name);
  return groups.find((c) => !c.archived) ?? groups[0] ?? null;
}

type ClockSource =
  | { kind: "wake"; steward: string; wake: ClockWake }
  | { kind: "history"; steward: string; conversationId: string; seq: number };

export function clockSources(
  conversations: readonly Conversation[],
  clockHandle: string,
  stewards: readonly string[],
): ClockSource[] {
  const known = new Set(stewards);
  return conversations.flatMap((c): ClockSource[] => {
    if (c.kind !== "dm" || c.last === null) return [];
    const members = new Set(c.members);
    const steward = [...members].find((m) => m !== clockHandle);
    if (!members.has(clockHandle) || members.size !== 2) return [];
    if (steward === undefined || !known.has(steward)) return [];
    if (c.last.sender === clockHandle) {
      return [
        {
          kind: "wake",
          steward,
          wake: { steward, messageId: c.last.id, at: c.last.createdAt, body: c.last.preview },
        },
      ];
    }
    return [{ kind: "history", steward, conversationId: c.id, seq: c.last.seq }];
  });
}

export function wakeFromHistory(
  steward: string,
  messages: readonly ChatMessage[],
  clockHandle: string,
): ClockWake | null {
  const newest = messages
    .filter((m) => m.sender === clockHandle)
    .reduce<ChatMessage | null>((best, m) => (best === null || m.seq > best.seq ? m : best), null);
  return newest && { steward, messageId: newest.id, at: newest.createdAt, body: newest.body };
}

export function sortWakes(wakes: readonly ClockWake[]): ClockWake[] {
  return wakes.toSorted(
    (a, b) => Date.parse(b.at) - Date.parse(a.at) || a.steward.localeCompare(b.steward),
  );
}

function daysBetween(since: string, today: string): string[] {
  const start = Date.parse(`${since}T00:00:00Z`);
  const end = Date.parse(`${today}T00:00:00Z`);
  const count = Math.max(0, Math.round((end - start) / DAY_MS) + 1);
  return Array.from({ length: count }, (_, i) => dayKey(start + i * DAY_MS));
}

function sumKnown(values: readonly (number | null)[]): number | null {
  const known = values.filter((v): v is number => v !== null);
  return known.length > 0 ? known.reduce((a, b) => a + b, 0) : null;
}

function homeLabel(home: UsageHome | null, homeDir: string): string {
  return home ? `${home.source}:${replaceHome(home.dir, homeDir)}` : "default";
}

export function joinUsage(
  runs: readonly UsageRunResult[],
  options: { now: number; days: number; homeDir: string },
): UsageTotals {
  const today = dayKey(options.now);
  const since = usageSince(options.now, options.days);
  const dayTotals = new Map<string, number>(daysBetween(since, today).map((day) => [day, 0]));
  for (const [day, tokens] of runs.flatMap((r) => Object.entries(r.usage.perDay))) {
    dayTotals.set(day, (dayTotals.get(day) ?? 0) + tokens);
  }
  const perDay: UsageDay[] = [...dayTotals.entries()]
    .map(([day, tokens]) => ({ day, tokens }))
    .toSorted((a, b) => a.day.localeCompare(b.day));

  const rows = runs.flatMap((r) => r.usage.rows);
  const keys = [...new Set(rows.map((row) => row.key))];
  const perSource: UsageBySource[] = keys
    .map((source) => {
      const own = rows.filter((row) => row.key === source);
      return {
        source,
        tokens: own.reduce((sum, row) => sum + row.tokens, 0),
        cost: sumKnown(own.map((row) => row.cost)),
        costPartial: own.some((row) => row.costPartial || row.cost === null),
      };
    })
    .toSorted((a, b) => b.tokens - a.tokens || a.source.localeCompare(b.source));

  const someRowPriced = rows.some((row) => row.cost !== null);
  const someRowUnpriced = rows.some((row) => row.cost === null);
  return {
    since,
    days: options.days,
    homes: runs.map((r) => homeLabel(r.home, options.homeDir)),
    tokens: runs.reduce((sum, r) => sum + r.usage.totalTokens, 0),
    cost: sumKnown(runs.map((r) => r.usage.totalCost)),
    costPartial:
      runs.some((r) => r.usage.costPartial) ||
      rows.some((row) => row.costPartial) ||
      (someRowPriced && someRowUnpriced),
    perDay,
    perSource,
  };
}

export function sortQuotas(windows: readonly QuotaWindow[]): QuotaWindow[] {
  return windows.toSorted(
    (a, b) => a.provider.localeCompare(b.provider) || a.window.localeCompare(b.window),
  );
}
