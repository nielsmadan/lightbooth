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
  action?: ReactNode;
  stats?: ReactNode;
}

export function PageHeader({ title, icon, domain, summary, action, stats }: PageHeaderProps) {
  return (
    <div className="ui-pagehead" data-domain={domain}>
      <div className="ui-pagehead-top">
        <div className="ui-pagehead-title">
          <IconTile name={icon} size="large" />
          <div>
            <h1>{title}</h1>
            {summary ? <p>{summary}</p> : null}
          </div>
        </div>
        {action ? <div className="ui-pagehead-action">{action}</div> : null}
      </div>
      {stats ? <StatGroup>{stats}</StatGroup> : null}
    </div>
  );
}
