import type {
  ChatMessage,
  ClockHealth,
  ClockLogEntry,
  ClockLogPage,
  ClockSelfCheck,
  ClockTrace,
  ClockTrigger,
  ClockTriggers,
  ClockWake,
  HealthCheck,
  SessionView,
  StartCheck,
  StewardView,
} from "../shared/api";
import type { BellhopAgent, BellhopSession } from "./sources/bellhop";
import type { CallboardMessage, Conversation } from "./sources/callboard";
import type { HlsCheck, HlsSession } from "./sources/hooklinesinker";
import type {
  SmEntry,
  SmHealth,
  SmLogPage,
  SmSelfCheck,
  SmStartCheck,
  SmStatus,
  SmTrace,
  SmTrigger,
} from "./sources/slimemold";

function byKey<T>(items: readonly T[], key: (item: T) => string): Map<string, T> {
  return new Map(items.map((item) => [key(item), item]));
}

function sessionFromHls(s: HlsSession): SessionView {
  return {
    id: s.session.id,
    harness: s.agent,
    title: s.session.title,
    phase: s.phase,
    lastEvent: s.event,
    observedAt: s.observedAt,
    startedAt: s.process?.startedAt ?? null,
    model: s.session.model,
    effort: s.session.effort,
    turns: s.activity?.turns ?? null,
    subagents: s.activity?.subagents ?? null,
    repo: s.git?.repo ?? null,
    branch: s.git?.branch ?? null,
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
    ...(hlsSessions ?? []).map((s) => [s.session.id, sessionFromHls(s)] as const),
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

type ClockCandidate =
  | { kind: "wake"; steward: string; wake: ClockWake }
  | { kind: "history"; steward: string; conversationId: string; seq: number };

export function clockCandidates(
  conversations: readonly Conversation[],
  clockHandle: string,
  stewards: readonly string[],
): ClockCandidate[] {
  const known = new Set(stewards);
  return conversations.flatMap((c): ClockCandidate[] => {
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

export function toChatMessages(messages: readonly CallboardMessage[]): ChatMessage[] {
  return messages.map(({ id, seq, sender, body, createdAt, parentId, bodyTruncated }) => ({
    id,
    seq,
    sender,
    body,
    createdAt,
    parentId,
    bodyTruncated,
  }));
}

export function wakeFromHistory(
  steward: string,
  messages: readonly CallboardMessage[],
  clockHandle: string,
): ClockWake | null {
  const newest = messages
    .filter((m) => m.sender === clockHandle)
    .reduce<CallboardMessage | null>(
      (best, m) => (best === null || m.seq > best.seq ? m : best),
      null,
    );
  return newest && { steward, messageId: newest.id, at: newest.createdAt, body: newest.body };
}

export function sortWakes(wakes: readonly ClockWake[]): ClockWake[] {
  return wakes.toSorted(
    (a, b) => Date.parse(b.at) - Date.parse(a.at) || a.steward.localeCompare(b.steward),
  );
}

export function toClockHealth(health: SmHealth): ClockHealth {
  return {
    version: health.version,
    commit: health.commit,
    generatedAt: health.generatedAt,
    jobs: health.jobs.map((job) => ({ ...job })),
    leftoverSessions: health.leftoverSessions,
  };
}

export function toClockSelfCheck(selfCheck: SmSelfCheck): ClockSelfCheck {
  return {
    version: selfCheck.version,
    commit: selfCheck.commit,
    generatedAt: selfCheck.generatedAt,
    checks: selfCheck.checks.map(({ name, pass, message }) => ({ name, pass, message })),
  };
}

export function toStartCheck(check: SmStartCheck): StartCheck {
  return { decision: check.decision, reason: check.reason };
}

function toLogEntry(entry: SmEntry): ClockLogEntry {
  return { ...entry };
}

export function toLogPage(page: SmLogPage): ClockLogPage {
  return { entries: page.entries.map(toLogEntry), nextBefore: page.nextBefore };
}

function toTrigger(trigger: SmTrigger): ClockTrigger {
  return { ...trigger, actions: [...trigger.actions] };
}

export function toClockTriggers(status: SmStatus): ClockTriggers {
  return {
    agents: status.agents.map((agent) => ({ ...agent })),
    triggers: status.triggers.map(toTrigger).toSorted((a, b) => b.at - a.at),
  };
}

export function toClockTrace(trace: SmTrace): ClockTrace {
  return {
    trigger: toTrigger(trace.trigger),
    actions: trace.actions.map(toLogEntry),
    links: { ...trace.links },
  };
}
