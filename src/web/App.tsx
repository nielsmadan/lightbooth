import { useEffect, useMemo, useState } from "react";
import type { UsageResponse } from "../shared/api";
import { type Client, createClient } from "./api";
import { ClockView } from "./Clock";
import { Fleet } from "./Fleet";
import { PullsView } from "./Pulls";
import { Recent } from "./Recent";
import { StatusView } from "./Status";
import { Banner, Loading, nowOf, useLocalNow } from "./shell";
import { Usage } from "./Usage";
import { type PollState, usePoll } from "./usePoll";

const FLEET_MS = 10_000;
const RECENT_MS = 30_000;
const USAGE_MS = 300_000;

export type View = "fleet" | "clock" | "prs" | "usage" | "status";

export function viewOf(hash: string): View {
  return hash === "#status"
    ? "status"
    : hash === "#clock"
      ? "clock"
      : hash === "#prs"
        ? "prs"
        : hash === "#usage"
          ? "usage"
          : "fleet";
}

function useView(): View {
  const [view, setView] = useState(() => viewOf(window.location.hash));
  useEffect(() => {
    const onHash = () => setView(viewOf(window.location.hash));
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);
  return view;
}

function Nav({ view }: { view: View }) {
  const link = (target: View, href: string, label: string) => (
    <a href={href} aria-current={view === target ? "page" : undefined}>
      {label}
    </a>
  );
  return (
    <nav className="views" aria-label="Views">
      {link("fleet", "#", "Fleet")}
      {link("clock", "#clock", "Clock")}
      {link("prs", "#prs", "PRs")}
      {link("usage", "#usage", "Usage")}
      {link("status", "#status", "Status")}
    </nav>
  );
}

function FleetView({
  client,
  localNow,
  usage,
}: {
  client: Client;
  localNow: number;
  usage: PollState<UsageResponse>;
}) {
  const fleet = usePoll(client.fleet, FLEET_MS);
  const recent = usePoll(client.recent, RECENT_MS);
  return (
    <>
      <Banner errors={[fleet, recent, usage]} localNow={localNow} />
      <main className="layout">
        {fleet.data ? (
          <Fleet fleet={fleet.data} now={nowOf(fleet, localNow)} />
        ) : (
          <Loading name="Alive" area="fleet" />
        )}
        {recent.data ? (
          <Recent recent={recent.data} now={nowOf(recent, localNow)} />
        ) : (
          <Loading name="Recently" area="recent" />
        )}
      </main>
    </>
  );
}

export function App({ baseUrl = "" }: { baseUrl?: string }) {
  const client = useMemo(() => createClient(baseUrl), [baseUrl]);
  const view = useView();
  const localNow = useLocalNow();

  return <AppScreen client={client} view={view} localNow={localNow} />;
}

export function AppScreen({
  client,
  view,
  localNow,
}: {
  client: Client;
  view: View;
  localNow: number;
}) {
  const usage = usePoll(client.usage, USAGE_MS);
  return (
    <div className="page">
      <header className="top">
        <h1>Lightbooth</h1>
        <Nav view={view} />
      </header>
      {view === "status" ? (
        <StatusView client={client} localNow={localNow} />
      ) : view === "usage" ? (
        <>
          <Banner errors={[usage]} localNow={localNow} />
          <main>
            {usage.data ? (
              <Usage usage={usage.data} now={nowOf(usage, localNow)} />
            ) : (
              <Loading name="Usage" area="usage" />
            )}
          </main>
        </>
      ) : view === "prs" ? (
        <PullsView client={client} localNow={localNow} />
      ) : view === "clock" ? (
        <ClockView client={client} localNow={localNow} />
      ) : (
        <FleetView client={client} localNow={localNow} usage={usage} />
      )}
    </div>
  );
}
