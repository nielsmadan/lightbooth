import type { ReactNode } from "react";
import { fullTime, type Instant, instantMs, pastText, type TimeFormat } from "./time";

export interface WhenProps {
  at: Instant | null;
  now: number;
  format?: TimeFormat;
  before?: string;
  after?: string;
  unknown?: ReactNode;
}

export function When({
  at,
  now,
  format = pastText,
  before = "",
  after = "",
  unknown = "—",
}: WhenProps) {
  const ms = instantMs(at);
  if (ms === null)
    return (
      <>
        {before}
        {unknown}
        {after}
      </>
    );
  return (
    <time dateTime={new Date(ms).toISOString()} title={fullTime(ms)}>
      {`${before}${format(ms, now)}${after}`}
    </time>
  );
}
