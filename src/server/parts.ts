import type {
  ChatMessage,
  ClockWake,
  GroupView,
  HealthCheck,
  QuotaWindow,
  SessionView,
  Sourced,
  StewardView,
  UsageTotals,
} from "../shared/api";
import type { UsageFeed } from "./feeds";
import {
  clockCandidates,
  findGroup,
  joinOtherSessions,
  joinStewards,
  sortHealth,
  sortQuotas,
  sortWakes,
  toChatMessages,
  wakeFromHistory,
} from "./model";
import { type Fetched, failedPart, sourced, toSourceError, valueOrNull } from "./sourced";
import type { BellhopAgent, BellhopSession } from "./sources/bellhop";
import type { Conversation, History } from "./sources/callboard";
import type { Parsed } from "./sources/common";
import type { HlsCheck, HlsSession } from "./sources/hooklinesinker";
import type { RlWindow } from "./sources/ringleader";

export type GetHistory = (conversationId: string, seq: number) => Promise<Fetched<History>>;

export interface FleetSources {
  agents: Fetched<Parsed<BellhopAgent>>;
  bellhopSessions: Fetched<Parsed<BellhopSession>>;
  hlsSessions: Fetched<Parsed<HlsSession>>;
}

export function stewardsPart(fleet: FleetSources): Sourced<StewardView[]> {
  const { agents, hlsSessions, bellhopSessions } = fleet;
  return sourced(
    { required: { agents }, optional: { hlsSessions, bellhopSessions } },
    (required, optional) =>
      joinStewards(
        required.agents.value.records,
        valueOrNull(optional.hlsSessions)?.records ?? null,
        valueOrNull(optional.bellhopSessions)?.records ?? null,
      ),
  );
}

export function otherSessionsPart(fleet: FleetSources): Sourced<SessionView[]> {
  const { agents, hlsSessions, bellhopSessions } = fleet;
  return sourced(
    { required: { hlsSessions }, optional: { agents, bellhopSessions } },
    (required, optional) =>
      joinOtherSessions(
        required.hlsSessions.value.records,
        valueOrNull(optional.agents)?.records ?? null,
        valueOrNull(optional.bellhopSessions)?.records ?? null,
      ),
  );
}

export function healthPart(doctor: Fetched<Parsed<HlsCheck>>): Sourced<HealthCheck[]> {
  return sourced({ required: { doctor }, optional: {} }, (required) =>
    sortHealth(required.doctor.value.records),
  );
}

export async function groupPart(
  conversations: Fetched<Parsed<Conversation>>,
  groupName: string,
  getHistory: GetHistory,
): Promise<Sourced<GroupView>> {
  if (!conversations.ok) {
    const error = toSourceError(conversations.error, conversations.feed);
    return failedPart(error, conversations.loadedAt, []);
  }
  const group = findGroup(conversations.value.records, groupName);
  if (group === null) {
    const { source, command } = conversations.feed;
    return failedPart(
      { source, command, message: `group not found: ${groupName}` },
      conversations.loadedAt,
      conversations.value.warnings,
    );
  }
  const view = (messages: ChatMessage[]): GroupView => ({
    id: group.id,
    name: group.name ?? groupName,
    members: group.members,
    messages,
  });
  if (group.last === null)
    return sourced({ required: { conversations }, optional: {} }, () => view([]));
  const history = await getHistory(group.id, group.last.seq);
  return sourced({ required: { conversations, history }, optional: {} }, (required) =>
    view(toChatMessages(required.history.value.records)),
  );
}

export async function clockPart(
  conversations: Fetched<Parsed<Conversation>>,
  agents: Fetched<Parsed<BellhopAgent>>,
  clockHandle: string,
  getHistory: GetHistory,
): Promise<Sourced<ClockWake[]>> {
  const required = { conversations, agents };
  if (!conversations.ok || !agents.ok) return sourced({ required, optional: {} }, () => []);
  const candidates = clockCandidates(
    conversations.value.records,
    clockHandle,
    agents.value.records.map((a) => a.agent),
  );
  const fromLast = candidates.flatMap((s) => (s.kind === "wake" ? [s.wake] : []));
  const fetched = await Promise.all(
    candidates
      .flatMap((s) => (s.kind === "history" ? [s] : []))
      .map(async (s) => {
        const history = await getHistory(s.conversationId, s.seq);
        const label = `callboard history for ${s.steward}`;
        return { ...s, history: { ...history, feed: { ...history.feed, label } } };
      }),
  );
  const optional = Object.fromEntries(fetched.map((f) => [f.conversationId, f.history]));
  return sourced({ required, optional }, () =>
    sortWakes([
      ...fromLast,
      ...fetched.flatMap((f) => {
        const wake = wakeFromHistory(f.steward, valueOrNull(f.history)?.records ?? [], clockHandle);
        return wake ? [wake] : [];
      }),
    ]),
  );
}

export function totalsPart(usage: Fetched<UsageFeed>): Sourced<UsageTotals> {
  return sourced({ required: { usage }, optional: {} }, (required) => required.usage.value.data);
}

export function quotasPart(windows: Fetched<Parsed<RlWindow>>): Sourced<QuotaWindow[]> {
  return sourced({ required: { windows }, optional: {} }, (required) =>
    sortQuotas(required.windows.value.records),
  );
}
