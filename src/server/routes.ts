import type { FleetResponse, RecentResponse, UsageResponse } from "../shared/api";
import type { Config } from "./config";
import type { Feeds } from "./feeds";
import {
  clockPart,
  groupPart,
  healthPart,
  otherSessionsPart,
  quotasPart,
  stewardsPart,
  totalsPart,
} from "./parts";
import { iso } from "./sourced";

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
  const { clockHandle } = recent;
  const [conversations, agents] = await Promise.all([
    feeds.conversations(),
    clockHandle === null ? null : feeds.agents(),
  ]);
  if (conversations.ok) feeds.history.retain(conversations.value.records.map((c) => c.id));
  const serverTime = iso(now());
  const [group, clock] = await Promise.all([
    groupPart(conversations, recent.group, feeds.history.get),
    clockHandle === null || agents === null
      ? null
      : clockPart(conversations, agents, clockHandle, feeds.history.get),
  ]);
  return { serverTime, group, clock };
}

export async function usageResponse(feeds: Feeds, now: () => number): Promise<UsageResponse> {
  const [usage, windows] = await Promise.all([feeds.usage(), feeds.windows()]);
  return {
    serverTime: iso(now()),
    totals: totalsPart(usage),
    quotas: quotasPart(windows),
  };
}
