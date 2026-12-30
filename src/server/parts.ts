import type {
  AccountLimits,
  ChatMessage,
  ClockHealth,
  ClockLogPage,
  ClockSelfCheck,
  ClockTrace,
  ClockTriggers,
  ClockWake,
  GroupView,
  HealthCheck,
  ModelsSnapshot,
  SessionView,
  Sourced,
  StandardsSnapshot,
  StartCheck,
  StewardView,
  UsageReport,
} from "../shared/api";
import {
  clockCandidates,
  findGroup,
  joinOtherSessions,
  joinStewards,
  sortHealth,
  sortWakes,
  toChatMessages,
  toClockHealth,
  toClockSelfCheck,
  toClockTrace,
  toClockTriggers,
  toLogPage,
  toStartCheck,
  wakeFromHistory,
} from "./model";
import { type Fetched, failedPart, sourced, toSourceError, valueOrNull } from "./sourced";
import type { BellhopAgent, BellhopSession } from "./sources/bellhop";
import type { Conversation, History } from "./sources/callboard";
import type { Parsed } from "./sources/common";
import type { HlsCheck, HlsSession } from "./sources/hooklinesinker";
import type {
  SmHealth,
  SmLogPage,
  SmModels,
  SmSelfCheck,
  SmStandards,
  SmStartCheck,
  SmStatus,
  SmTrace,
  SmUsageReport,
} from "./sources/slimemold";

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

export async function clockWakesPart(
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

export function usageReportPart(usage: Fetched<SmUsageReport>): Sourced<UsageReport> {
  return sourced({ required: { usage }, optional: {} }, (required) => required.usage.value.report);
}

export function limitsPart(limits: Fetched<Parsed<AccountLimits>>): Sourced<AccountLimits[]> {
  return sourced(
    { required: { limits }, optional: {} },
    (required) => required.limits.value.records,
  );
}

export function standardsPart(standards: Fetched<SmStandards>): Sourced<StandardsSnapshot> {
  return sourced(
    { required: { standards }, optional: {} },
    (required) => required.standards.value.snapshot,
  );
}

export function modelsPart(models: Fetched<SmModels>): Sourced<ModelsSnapshot> {
  return sourced(
    { required: { models }, optional: {} },
    (required) => required.models.value.snapshot,
  );
}

export function clockHealthPart(health: Fetched<SmHealth>): Sourced<ClockHealth> {
  return sourced({ required: { health }, optional: {} }, (required) =>
    toClockHealth(required.health.value),
  );
}

export function selfCheckPart(selfCheck: Fetched<SmSelfCheck>): Sourced<ClockSelfCheck> {
  return sourced({ required: { selfCheck }, optional: {} }, (required) =>
    toClockSelfCheck(required.selfCheck.value),
  );
}

export function pausePart(startCheck: Fetched<SmStartCheck>): Sourced<StartCheck> {
  return sourced({ required: { startCheck }, optional: {} }, (required) =>
    toStartCheck(required.startCheck.value),
  );
}

export function logPart(log: Fetched<SmLogPage>): Sourced<ClockLogPage> {
  return sourced({ required: { log }, optional: {} }, (required) => toLogPage(required.log.value));
}

export function triggersPart(status: Fetched<SmStatus>): Sourced<ClockTriggers> {
  return sourced({ required: { status }, optional: {} }, (required) =>
    toClockTriggers(required.status.value),
  );
}

export function tracePart(trace: Fetched<SmTrace>): Sourced<ClockTrace> {
  return sourced({ required: { trace }, optional: {} }, (required) =>
    toClockTrace(required.trace.value),
  );
}
