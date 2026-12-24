import type { ReactNode } from "react";
import { Icon, type IconName } from "./Icon";
import { TONE_ICONS, type Tone } from "./tone";

interface PillProps {
  tone?: Tone;
  icon?: IconName | null;
  title?: string;
  children: ReactNode;
}

export function Pill({
  tone = "neutral",
  icon = TONE_ICONS[tone] ?? null,
  title,
  children,
}: PillProps) {
  return (
    <span className="ui-pill" data-tone={tone} title={title}>
      {icon ? <Icon name={icon} size={12} /> : null}
      {children}
    </span>
  );
}
