import { type CSSProperties, type ReactNode, useId } from "react";

type Span = 3 | 4 | 5 | 6 | 7 | 8 | 9 | 12;

interface CardProps {
  title: string;
  count?: number | string | null;
  action?: { href: string; label: string };
  footer?: ReactNode;
  span?: Span;
  attention?: boolean;
  children: ReactNode;
}

const spanStyle = (span: Span) => ({ "--span": span }) as CSSProperties;

export function CardGrid({ children }: { children: ReactNode }) {
  return <div className="ui-grid">{children}</div>;
}

export function CardColumn({ span, children }: { span: Span; children: ReactNode }) {
  return (
    <div className="ui-column" style={spanStyle(span)}>
      {children}
    </div>
  );
}

function Count({ count }: { count: number | string | null | undefined }) {
  if (count === undefined) return null;
  return (
    <>
      {" "}
      <span className="ui-count">{count ?? "—"}</span>
    </>
  );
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
      style={spanStyle(span)}
    >
      <div className="ui-card-head">
        <h2>
          <span id={id}>{title}</span>
          <Count count={count} />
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

interface SubsectionProps {
  title: string;
  count?: number | string | null;
  children: ReactNode;
}

export function Subsection({ title, count, children }: SubsectionProps) {
  return (
    <div className="ui-subsection">
      <h3>
        {title}
        <Count count={count} />
      </h3>
      {children}
    </div>
  );
}
