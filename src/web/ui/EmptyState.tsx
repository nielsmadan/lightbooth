import type { ReactNode } from "react";

interface EmptyStateProps {
  children: ReactNode;
  tick?: boolean;
}

export function EmptyState({ children, tick = true }: EmptyStateProps) {
  return (
    <p className="ui-empty">
      {tick ? (
        <span className="ui-empty-tick" aria-hidden="true">
          ✓
        </span>
      ) : null}
      {children}
    </p>
  );
}
