import { type ReactNode, type RefObject, useEffect, useRef } from "react";
import { Icon, type IconName } from "./Icon";
import { nextTheme, type Theme } from "./theme";

export interface Tab {
  id: string;
  label: string;
  icon?: IconName;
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

const showTab = (tab: Element | null) =>
  tab?.scrollIntoView?.({ block: "nearest", inline: "center" });

function TabLink({ tab, current, counts }: { tab: Tab; current: boolean; counts: string }) {
  const link = useRef<HTMLAnchorElement>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: a badge that appears moves the current tab
  useEffect(() => {
    if (current) showTab(link.current);
  }, [current, counts]);
  return (
    <a
      ref={link}
      className="ui-tab"
      href={`#${tab.id}`}
      aria-current={current ? "page" : undefined}
    >
      {tab.icon ? <Icon name={tab.icon} size={16} /> : null}
      {tab.label}
      <TabCount count={tab.count} />
    </a>
  );
}

const THEME_ICONS = { system: "system", light: "sun", dark: "moon" } as const;

function BrandMark() {
  return (
    <svg className="ui-brand-mark" width={28} height={28} viewBox="0 0 28 28" aria-hidden="true">
      <rect width="28" height="28" rx="8" fill="currentColor" />
      <circle cx="14" cy="8" r="3" className="ui-brand-lamp" />
      <path d="M11.8 12.5h4.4L21 22H7z" className="ui-brand-beam" />
    </svg>
  );
}

function markEdges(strip: HTMLElement) {
  strip.toggleAttribute("data-more-start", strip.scrollLeft > 1);
  strip.toggleAttribute(
    "data-more-end",
    strip.scrollLeft + strip.clientWidth < strip.scrollWidth - 1,
  );
}

function useTabStrip(strip: RefObject<HTMLElement | null>) {
  useEffect(() => {
    if (strip.current) markEdges(strip.current);
  });
  useEffect(() => {
    const el = strip.current;
    if (!el) return;
    const scrolled = () => markEdges(el);
    el.addEventListener("scroll", scrolled, { passive: true });
    const resized =
      typeof ResizeObserver === "undefined"
        ? null
        : new ResizeObserver(() => {
            showTab(el.querySelector('[aria-current="page"]'));
            markEdges(el);
          });
    resized?.observe(el);
    return () => {
      el.removeEventListener("scroll", scrolled);
      resized?.disconnect();
    };
  }, [strip]);
}

export function AppBar({ tabs, current, freshness, theme, onTheme }: AppBarProps) {
  const counts = tabs.map((tab) => tab.count).join();
  const next = nextTheme(theme);
  const label = `Theme: ${theme}. Switch to ${next}`;
  const nav = useRef<HTMLElement>(null);
  useTabStrip(nav);
  return (
    <header className="ui-appbar">
      <div className="ui-appbar-inner">
        <span className="ui-brand">
          <BrandMark />
          <span className="ui-brand-name">Lightbooth</span>
        </span>
        <nav ref={nav} className="ui-tabs" aria-label="Views">
          {tabs.map((tab) => (
            <TabLink key={tab.id} tab={tab} current={tab.id === current} counts={counts} />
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
            <Icon name={THEME_ICONS[theme]} size={16} />
          </button>
        </div>
      </div>
    </header>
  );
}
