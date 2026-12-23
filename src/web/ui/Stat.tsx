import type { ReactNode } from "react";
import type { Tone } from "./tone";

interface StatProps {
  value: ReactNode;
  label: string;
  tone?: Exclude<Tone, "neutral" | "info">;
  unknownHint?: string;
}

export function Unknown({ hint = "Not known" }: { hint?: string }) {
  return (
    <span title={hint}>
      <span aria-hidden="true">—</span>
      <span className="ui-hidden">{hint}</span>
    </span>
  );
}

export function Stat({ value, label, tone, unknownHint }: StatProps) {
  const unknown = value === null || value === undefined;
  return (
    <div className="ui-stat" data-tone={unknown ? undefined : tone}>
      <span className="ui-stat-value">{unknown ? <Unknown hint={unknownHint} /> : value}</span>
      <span className="ui-stat-label">{label}</span>
    </div>
  );
}

export function StatGroup({ children }: { children: ReactNode }) {
  return <div className="ui-stats">{children}</div>;
}
