import type { ReactNode } from "react";
import { Icon, type IconName } from "./Icon";

interface EmptyStateProps {
  children: ReactNode;
  tick?: boolean;
  icon?: IconName;
}

export function EmptyState({ children, tick = true, icon = "info" }: EmptyStateProps) {
  return (
    <p className="ui-empty" data-tick={tick || undefined}>
      <Icon name={tick ? "tick" : icon} size={18} />
      <span>{children}</span>
    </p>
  );
}
