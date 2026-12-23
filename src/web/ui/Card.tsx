import { type CSSProperties, type ReactNode, useId } from "react";

interface CardProps {
  title: string;
  count?: number | string | null;
  action?: { href: string; label: string };
  footer?: ReactNode;
  span?: 3 | 4 | 5 | 6 | 7 | 8 | 9 | 12;
  attention?: boolean;
  children: ReactNode;
}

export function CardGrid({ children }: { children: ReactNode }) {
  return <div className="ui-grid">{children}</div>;
}

export function Card({
  title,
  count,
  action,
  footer,
  span = 12,
  attention = false,
  children,
}: CardProps) {
  const id = useId();
  return (
    <section
      className="ui-card"
      aria-labelledby={id}
      data-attention={attention || undefined}
      style={{ "--span": span } as CSSProperties}
    >
      <div className="ui-card-head">
        <h2>
          <span id={id}>{title}</span>{" "}
          {count === undefined ? null : <span className="ui-count">{count ?? "—"}</span>}
        </h2>
        {action ? (
          <a className="ui-card-action" href={action.href}>
            {action.label} <span aria-hidden="true">→</span>
          </a>
        ) : null}
      </div>
      <div className="ui-card-body">{children}</div>
      {footer ? <div className="ui-card-foot">{footer}</div> : null}
    </section>
  );
}
