import { type ReactNode, useEffect, useRef } from "react";
import { nextTheme, type Theme } from "./theme";

export interface Tab {
  id: string;
  label: string;
  count?: number | string | null;
}

interface AppBarProps {
  tabs: readonly Tab[];
  current: string;
  freshness?: ReactNode;
  theme: Theme;
  onTheme: (theme: Theme) => void;
}

function TabCount({ count }: { count: Tab["count"] }) {
  if (count === undefined || count === 0) return null;
  return (
    <span className="ui-badge" data-unknown={count === null || undefined}>
      {count ?? <span aria-hidden="true">—</span>}
      <span className="ui-hidden">{count === null ? " unknown" : " waiting for you"}</span>
    </span>
  );
}

function TabLink({ tab, current }: { tab: Tab; current: boolean }) {
  const link = useRef<HTMLAnchorElement>(null);
  useEffect(() => {
    if (current) link.current?.scrollIntoView?.({ block: "nearest", inline: "center" });
  }, [current]);
  return (
    <a
      ref={link}
      className="ui-tab"
      href={`#${tab.id}`}
      aria-current={current ? "page" : undefined}
    >
      {tab.label}
      <TabCount count={tab.count} />
    </a>
  );
}

export function AppBar({ tabs, current, freshness, theme, onTheme }: AppBarProps) {
  const next = nextTheme(theme);
  const label = `Theme: ${theme}. Switch to ${next}`;
  return (
    <header className="ui-appbar">
      <div className="ui-appbar-inner">
        <span className="ui-brand">Lightbooth</span>
        <nav className="ui-tabs" aria-label="Views">
          {tabs.map((tab) => (
            <TabLink key={tab.id} tab={tab} current={tab.id === current} />
          ))}
        </nav>
        <div className="ui-appbar-side">
          {freshness}
          <button
            type="button"
            className="ui-theme"
            aria-label={label}
            title={label}
            onClick={() => onTheme(next)}
          >
            <span className="ui-theme-mark" data-theme-choice={theme} />
          </button>
        </div>
      </div>
    </header>
  );
}
