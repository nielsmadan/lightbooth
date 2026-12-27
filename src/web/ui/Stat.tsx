import type { ReactNode } from "react";
import { Icon, type IconName } from "./Icon";
import type { Domain, Tone } from "./tone";

interface StatProps {
  value: ReactNode;
  label: string;
  detail?: ReactNode;
  icon?: IconName;
  domain?: Domain;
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

export function Stat({ value, label, detail, icon, domain, href, tone, unknownHint }: StatProps) {
  const unknown = value === null || value === undefined;
  const content = (
    <>
      {icon ? <Icon name={icon} size={20} /> : null}
      <span className="ui-stat-value">{unknown ? <Unknown hint={unknownHint} /> : value}</span>{" "}
      <span className="ui-stat-label">{label}</span>
      {detail ? <span className="ui-stat-detail">{detail}</span> : null}
    </>
  );
  const shared = {
    className: "ui-stat",
    "data-tone": unknown ? undefined : tone,
    "data-domain": domain,
  };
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
