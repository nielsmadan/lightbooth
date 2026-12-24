import type { ReactNode } from "react";
import { Icon, type IconName } from "./Icon";
import type { Tone } from "./tone";

interface ChipProps {
  icon?: IconName;
  tone?: Exclude<Tone, "neutral">;
  children: ReactNode;
}

export function Chip({ icon, tone, children }: ChipProps) {
  return (
    <span className="ui-chip" data-tone={tone}>
      {icon ? <Icon name={icon} size={12} /> : null}
      {children}
    </span>
  );
}

export function ChipList({ children }: { children: ReactNode }) {
  return <div className="ui-chips">{children}</div>;
}
