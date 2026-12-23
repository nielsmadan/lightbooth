import type { ReactNode } from "react";
import { Disclosure } from "./Disclosure";

interface RowProps {
  title: ReactNode;
  href?: string;
  linkLabel?: string;
  pill?: ReactNode;
  age?: ReactNode;
  meta?: ReactNode[];
  extra?: ReactNode;
  details?: ReactNode;
  open?: boolean;
  onToggle?: (open: boolean) => void;
}

export function RowList({ children }: { children: ReactNode }) {
  return <ul className="ui-rows">{children}</ul>;
}

const present = (item: ReactNode) =>
  item !== null && item !== undefined && item !== false && item !== "";

function RowLink({ href, label, children }: { href: string; label?: string; children: ReactNode }) {
  const external = !href.startsWith("#");
  return (
    <a
      href={href}
      aria-label={label}
      target={external ? "_blank" : undefined}
      rel={external ? "noopener noreferrer" : undefined}
    >
      {children}
    </a>
  );
}

export function Row({
  title,
  href,
  linkLabel,
  pill,
  age,
  meta = [],
  extra,
  details,
  open,
  onToggle,
}: RowProps) {
  const items = meta.filter(present);
  const line = (
    <div className="ui-row-line">
      <div className="ui-row-main">
        <span className="ui-row-title">
          {href ? (
            <RowLink href={href} label={linkLabel}>
              {title}
            </RowLink>
          ) : (
            title
          )}
        </span>
        {present(pill) || present(age) ? (
          <span className="ui-row-side">
            {pill}
            {present(age) ? <span className="ui-row-age">{age}</span> : null}
          </span>
        ) : null}
      </div>
      {items.length > 0 ? (
        <div className="ui-row-meta">
          {items.map((item, index) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: meta items are positional
            <span key={index}>{item}</span>
          ))}
        </div>
      ) : null}
      {present(extra) ? <div className="ui-row-extra">{extra}</div> : null}
    </div>
  );
  return (
    <li className="ui-row">
      {present(details) ? (
        <Disclosure summary={line} open={open} onToggle={onToggle}>
          {details}
        </Disclosure>
      ) : (
        line
      )}
    </li>
  );
}
