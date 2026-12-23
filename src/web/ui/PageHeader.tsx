import type { ReactNode } from "react";
import { StatGroup } from "./Stat";

interface PageHeaderProps {
  title: string;
  summary?: ReactNode;
  stats?: ReactNode;
}

export function PageHeader({ title, summary, stats }: PageHeaderProps) {
  return (
    <header className="ui-pagehead">
      <div className="ui-pagehead-text">
        <h1>{title}</h1>
        {summary ? <p>{summary}</p> : null}
      </div>
      {stats ? <StatGroup>{stats}</StatGroup> : null}
    </header>
  );
}
