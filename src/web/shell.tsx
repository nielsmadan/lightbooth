import { createContext, useContext, useEffect, useState } from "react";
import { describeError } from "./api";
import { serverNow } from "./time";
import { Card, type Domain, EmptyState, type IconName } from "./ui";
import type { PollState } from "./usePoll";
import { When } from "./When";

const TICK_MS = 5000;

export function nowOf<T extends { serverTime: string }>(
  state: PollState<T>,
  localNow: number,
): number {
  return state.data && state.receivedAt !== null
    ? serverNow(state.data.serverTime, state.receivedAt, localNow)
    : localNow;
}

export function useLocalNow(): number {
  const [localNow, setLocalNow] = useState(() => Date.now());
  useEffect(() => {
    const tick = () => {
      if (!document.hidden) setLocalNow(Date.now());
    };
    const id = setInterval(tick, TICK_MS);
    document.addEventListener("visibilitychange", tick);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", tick);
    };
  }, []);
  return localNow;
}

export interface PageFreshness {
  receivedAt: number;
  intervalMs: number;
}

export const FreshnessContext = createContext<(freshness: PageFreshness | null) => void>(() => {});

export function useReportFreshness(intervalMs: number, ...states: PollState<unknown>[]): void {
  const report = useContext(FreshnessContext);
  const received = states.flatMap(({ receivedAt }) => (receivedAt === null ? [] : [receivedAt]));
  const oldest = received.length > 0 ? Math.min(...received) : null;
  useEffect(() => {
    report(oldest === null ? null : { receivedAt: oldest, intervalMs });
    return () => report(null);
  }, [report, oldest, intervalMs]);
}

export function Banner({ errors, localNow }: { errors: PollState<unknown>[]; localNow: number }) {
  const failed = errors.find((s) => s.error);
  if (!failed) return null;
  const { receivedAt } = failed;
  return (
    <div className="ui-banner">
      <span role="alert">{describeError(failed.error)}</span>
      {receivedAt !== null ? (
        <When before=" (showing data from " at={receivedAt} now={localNow} after=")" />
      ) : null}
    </div>
  );
}

export function Loading({ name, icon, domain }: { name: string; icon: IconName; domain?: Domain }) {
  return (
    <Card title={name} icon={icon} domain={domain}>
      <EmptyState tick={false} icon="running">
        Loading...
      </EmptyState>
    </Card>
  );
}
