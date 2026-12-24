import type { ReactNode } from "react";
import type { IconName } from "./Icon";
import { IconTile } from "./IconTile";
import { StatGroup } from "./Stat";
import type { Domain } from "./tone";

interface PageHeaderProps {
  title: string;
  icon: IconName;
  domain?: Domain;
  summary?: ReactNode;
  stats?: ReactNode;
}

export function PageHeader({ title, icon, domain, summary, stats }: PageHeaderProps) {
  return (
    <div className="ui-pagehead" data-domain={domain}>
      <div className="ui-pagehead-title">
        <IconTile name={icon} size="large" />
        <div>
          <h1>{title}</h1>
          {summary ? <p>{summary}</p> : null}
        </div>
      </div>
      {stats ? <StatGroup>{stats}</StatGroup> : null}
    </div>
  );
}
