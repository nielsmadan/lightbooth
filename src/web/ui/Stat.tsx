import type { ReactNode } from "react";
import type { Tone } from "./tone";

interface StatProps {
  value: ReactNode;
  label: string;
  href?: string;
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

export function Stat({ value, label, href, tone, unknownHint }: StatProps) {
  const unknown = value === null || value === undefined;
  const content = (
    <>
      <span className="ui-stat-value">{unknown ? <Unknown hint={unknownHint} /> : value}</span>{" "}
      <span className="ui-stat-label">{label}</span>
    </>
  );
  const shared = { className: "ui-stat", "data-tone": unknown ? undefined : tone };
  return href ? (
    <a href={href} {...shared}>
      {content}
    </a>
  ) : (
    <div {...shared}>{content}</div>
  );
}

export function StatGroup({ children }: { children: ReactNode }) {
  return <div className="ui-stats">{children}</div>;
}
