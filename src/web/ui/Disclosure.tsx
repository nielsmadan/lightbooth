import type { ReactNode } from "react";

interface DisclosureProps {
  summary: ReactNode;
  children: ReactNode;
  open?: boolean;
  onToggle?: (open: boolean) => void;
  locked?: boolean;
}

export function Disclosure({ summary, children, open, onToggle, locked = false }: DisclosureProps) {
  return (
    <details
      className="ui-disclosure"
      open={locked || open}
      onToggle={(event) => {
        if (locked) event.currentTarget.open = true;
        else onToggle?.(event.currentTarget.open);
      }}
    >
      <summary aria-disabled={locked || undefined}>
        <div className="ui-disclosure-label">{summary}</div>
      </summary>
      <div className="ui-disclosure-body">{children}</div>
    </details>
  );
}
