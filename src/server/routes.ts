import type {
  ClockLogResponse,
  ClockResponse,
  ClockTraceResponse,
  ClockTriggersResponse,
  FleetResponse,
  LimitsResponse,
  ModelsResponse,
  PullsResponse,
  RecentResponse,
  StandardsResponse,
  UsageResponse,
  WorkResponse,
} from "../shared/api";
import type { Config } from "./config";
import { SourceFailure } from "./errors";
import type { Feeds } from "./feeds";
import {
  clockHealthPart,
  clockWakesPart,
  groupPart,
  healthPart,
  limitsPart,
  logPart,
  modelsPart,
  otherSessionsPart,
  pausePart,
  selfCheckPart,
  standardsPart,
  stewardsPart,
  tracePart,
  triggersPart,
  usageReportPart,
} from "./parts";
import { iso, sourced } from "./sourced";

export async function fleetResponse(feeds: Feeds, now: () => number): Promise<FleetResponse> {
  const [agents, bellhopSessions, hlsSessions, doctor] = await Promise.all([
    feeds.agents(),
    feeds.bellhopSessions(),
    feeds.hlsSessions(),
    feeds.hlsDoctor(),
  ]);
  const fleet = { agents, bellhopSessions, hlsSessions };
  return {
    serverTime: iso(now()),
    stewards: stewardsPart(fleet),
    otherSessions: otherSessionsPart(fleet),
    health: healthPart(doctor),
  };
}

export async function recentResponse(
  feeds: Feeds,
  recent: Config["recent"],
  now: () => number,
): Promise<RecentResponse> {
  const { group: groupName, clockHandle } = recent;
  if (groupName === null && clockHandle === null) {
    return { serverTime: iso(now()), group: null, clockWakes: null };
  }
  const [conversations, agents] = await Promise.all([
    feeds.conversations(),
    clockHandle === null ? null : feeds.agents(),
  ]);
  if (conversations.ok) feeds.history.retain(conversations.value.records.map((c) => c.id));
  const serverTime = iso(now());
  const [group, clockWakes] = await Promise.all([
    groupName === null ? null : groupPart(conversations, groupName, feeds.history.get),
    clockHandle === null || agents === null
      ? null
      : clockWakesPart(conversations, agents, clockHandle, feeds.history.get),
  ]);
  return { serverTime, group, clockWakes };
}

export async function usageResponse(
  feeds: Feeds,
  enabled: boolean,
  now: () => number,
): Promise<UsageResponse> {
  if (!enabled) return { serverTime: iso(now()), off: true };
  const usage = await feeds.usage();
  return { serverTime: iso(now()), report: usageReportPart(usage) };
}

export async function limitsResponse(
  feeds: Feeds,
  enabled: boolean,
  now: () => number,
): Promise<LimitsResponse> {
  if (!enabled) return { serverTime: iso(now()), off: true };
  const limits = await feeds.limits();
  return { serverTime: iso(now()), limits: limitsPart(limits) };
}

export async function standardsResponse(
  feeds: Feeds,
  enabled: boolean,
  now: () => number,
): Promise<StandardsResponse> {
  if (!enabled) return { serverTime: iso(now()), off: true };
  const standards = await feeds.standards();
  return { serverTime: iso(now()), standards: standardsPart(standards) };
}

export async function modelsResponse(
  feeds: Feeds,
  enabled: boolean,
  now: () => number,
): Promise<ModelsResponse> {
  if (!enabled) return { serverTime: iso(now()), off: true };
  const models = await feeds.models();
  return { serverTime: iso(now()), models: modelsPart(models) };
}

export async function clockResponse(feeds: Feeds, now: () => number): Promise<ClockResponse> {
  const [health, selfCheck, startCheck, log] = await Promise.all([
    feeds.clockHealth(),
    feeds.clockSelfCheck(),
    feeds.startCheck(),
    feeds.clockLog(null),
  ]);
  return {
    serverTime: iso(now()),
    health: clockHealthPart(health),
    selfcheck: selfCheckPart(selfCheck),
    pause: pausePart(startCheck),
    log: logPart(log),
  };
}

export async function clockLogResponse(
  feeds: Feeds,
  before: string,
  now: () => number,
): Promise<ClockLogResponse> {
  const log = await feeds.clockLog(before);
  return { serverTime: iso(now()), log: logPart(log) };
}

export async function clockTriggersResponse(
  feeds: Feeds,
  now: () => number,
): Promise<ClockTriggersResponse> {
  const status = await feeds.clockStatus();
  return { serverTime: iso(now()), triggers: triggersPart(status) };
}

export async function clockTraceResponse(
  feeds: Feeds,
  triggerId: string,
  now: () => number,
): Promise<ClockTraceResponse | null> {
  const trace = await feeds.clockTrace(triggerId);
  if (trace === null) return null;
  const notFound =
    !trace.ok && trace.error instanceof SourceFailure && trace.error.code === "trigger_not_found";
  return notFound ? null : { serverTime: iso(now()), trace: tracePart(trace) };
}

export async function pullsResponse(feeds: Feeds, now: () => number): Promise<PullsResponse> {
  const pulls = await feeds.pulls();
  const at = now();
  return {
    serverTime: iso(at),
    pulls: sourced({ required: { pulls }, optional: {} }, ({ pulls }) => ({
      generatedAt: pulls.value.generatedAt,
      maintainer: pulls.value.maintainer,
      repos: pulls.value.repos.map((repo) => ({
        ...repo,
        pulls: repo.pulls.filter((pull) => {
          const closed =
            pull.state === "closed"
              ? pull.closedAt
              : pull.state === "merged"
                ? pull.mergedAt
                : null;
          return (
            (pull.state !== "closed" && pull.state !== "merged") ||
            (closed !== null && closed * 1000 >= at - 14 * 86400_000 && closed * 1000 <= at)
          );
        }),
      })),
    })),
  };
}

export async function workResponse(feeds: Feeds, now: () => number): Promise<WorkResponse> {
  const work = await feeds.work();
  return {
    serverTime: iso(now()),
    work: sourced({ required: { work }, optional: {} }, ({ work }) => {
      const { warnings: _warnings, ...snapshot } = work.value;
      return snapshot;
    }),
  };
}
