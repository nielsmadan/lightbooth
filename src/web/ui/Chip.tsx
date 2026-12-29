import type { ReactNode } from "react";
import type { PullState } from "../../shared/api";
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

const PULL_STATES: Record<PullState, readonly [IconName, string]> = {
  draft: ["draft", "Draft"],
  open: ["pull", "Open"],
  merged: ["merge", "Merged"],
  closed: ["closed", "Closed"],
};

export function pullStateChip(state?: string | null) {
  if (!state || !Object.hasOwn(PULL_STATES, state)) return null;
  const [icon, label] = PULL_STATES[state as PullState];
  return (
    <Chip key="pull-state" icon={icon}>
      PR {label}
    </Chip>
  );
}

export function ChipList({ children }: { children: ReactNode }) {
  return <div className="ui-chips">{children}</div>;
}
