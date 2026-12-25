import { Children, Fragment, isValidElement, type ReactNode, useState } from "react";
import { Chip } from "./Chip";
import { Clamp } from "./Clamp";
import { Disclosure } from "./Disclosure";
import { Icon, type IconName } from "./Icon";
import { IconTile } from "./IconTile";
import type { Tone } from "./tone";

interface RowProps {
  title: ReactNode;
  icon?: IconName;
  tone?: Exclude<Tone, "neutral" | "info">;
  href?: string;
  linkLabel?: string;
  pill?: ReactNode;
  age?: ReactNode;
  action?: ReactNode;
  meta?: ReactNode[];
  extra?: ReactNode;
  details?: ReactNode;
  open?: boolean;
  onToggle?: (open: boolean) => void;
}

interface RowListProps {
  limit?: number;
  columns?: boolean;
  children: ReactNode;
}

export function RowList({ limit, columns, children }: RowListProps) {
  const [expanded, setExpanded] = useState(false);
  const rows = Children.toArray(children);
  const extra = limit === undefined ? 0 : Math.max(0, rows.length - limit);
  return (
    <ul className="ui-rows" data-columns={columns || undefined}>
      {expanded || extra === 0 ? rows : rows.slice(0, limit)}
      {extra > 0 ? (
        <li className="ui-more">
          <button
            type="button"
            className="ui-button"
            aria-expanded={expanded}
            onClick={() => setExpanded(!expanded)}
          >
            {expanded ? "Show fewer" : `Show ${extra} more`}
          </button>
        </li>
      ) : null}
    </ul>
  );
}

const present = (item: ReactNode) =>
  item !== null && item !== undefined && item !== false && item !== "";

function RowLink({ href, label, children }: { href: string; label?: string; children: ReactNode }) {
  const external = !href.startsWith("#");
  return (
    <a
      className="ui-row-link"
      href={href}
      aria-label={label}
      target={external ? "_blank" : undefined}
      rel={external ? "noopener noreferrer" : undefined}
    >
      {children}
      {external ? <Icon name="external" size={14} /> : null}
    </a>
  );
}

const isChip = (item: ReactNode) => isValidElement(item) && item.type === Chip;

export function Row({
  title,
  icon,
  tone,
  href,
  linkLabel,
  pill,
  age,
  action,
  meta = [],
  extra,
  details,
  open,
  onToggle,
}: RowProps) {
  const items = meta.filter(present);
  const line = (
    <div className="ui-row-line">
      {icon ? <IconTile name={icon} size="small" /> : null}
      <div className="ui-row-body">
        <div className="ui-row-main">
          <div className="ui-row-title">
            <Clamp
              lines={3}
              wrap={(text) =>
                href ? (
                  <RowLink href={href} label={linkLabel}>
                    {text}
                  </RowLink>
                ) : (
                  text
                )
              }
            >
              {title}
            </Clamp>
          </div>
          {present(pill) || present(age) || present(action) ? (
            <span className="ui-row-side">
              {pill}
              {present(age) ? <span className="ui-row-age">{age}</span> : null}
              {action}
            </span>
          ) : null}
        </div>
        {items.length > 0 ? (
          <div className="ui-row-meta">
            {items.map((item, index) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: meta items are positional
              <Fragment key={index}>{isChip(item) ? item : <Chip>{item}</Chip>}</Fragment>
            ))}
          </div>
        ) : null}
        {present(extra) ? (
          <div className="ui-row-extra">
            {typeof extra === "string" ? <Clamp>{extra}</Clamp> : extra}
          </div>
        ) : null}
      </div>
    </div>
  );
  return (
    <li className="ui-row" data-rail={tone}>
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
