import { useEffect, useMemo, useState } from "react";
import type { LimitsResponse, UsageResponse, WorkResponse } from "../shared/api";
import { type Client, createClient, pageTokenOf } from "./api";
import { ClockView } from "./Clock";
import { Fleet, FleetHeader, HealthCard } from "./Fleet";
import { HomeView } from "./Home";
import { ModelsView } from "./Models";
import { ProjectsView } from "./Projects";
import { PullsView } from "./Pulls";
import { Recent } from "./Recent";
import { STANDARDS_MS, StandardsView } from "./Standards";
import { StatusView } from "./Status";
import {
  Banner,
  FreshnessContext,
  Loading,
  nowOf,
  type PageFreshness,
  useLocalNow,
  useReportFreshness,
} from "./shell";
import { TodoView } from "./TodoView";
import { badgeText, selectList, selectTodo } from "./todo";
import { Usage } from "./Usage";
import { AppBar, CardColumn, CardGrid, Freshness, type Tab } from "./ui";
import { useTheme } from "./ui/theme";
import { type PollState, usePoll } from "./usePoll";
import { useWaitingControls, useWaitingRefresh } from "./waitingControls";

const FLEET_MS = 10_000;
const RECENT_MS = 30_000;
const USAGE_MS = 300_000;
const LIMITS_MS = 60_000;
const PULLS_MS = 30_000;
const WORK_MS = 30_000;
// After a change the server may finish an old read before a new one, 35 s each.
const WORK_TIMEOUT_MS = 80_000;

const TABS = [
  { id: "home", label: "Home", icon: "home" },
  { id: "todo", label: "Todo", icon: "todo" },
  { id: "status", label: "Status", icon: "status" },
  { id: "projects", label: "Projects", icon: "repo" },
  { id: "prs", label: "PRs", icon: "pull" },
  { id: "fleet", label: "Fleet", icon: "fleet" },
  { id: "clock", label: "Clock", icon: "clock" },
  { id: "usage", label: "Usage", icon: "usage" },
  { id: "standards", label: "Standards", icon: "standards" },
  { id: "models", label: "Models", icon: "models" },
] as const satisfies readonly Tab[];

export type View = (typeof TABS)[number]["id"];

const DEFAULT_VIEW: View = "home";
const PROJECT_PREFIX = "#projects/";

export function projectOf(hash: string): string | null {
  if (!hash.startsWith(PROJECT_PREFIX)) return null;
  const raw = hash.slice(PROJECT_PREFIX.length);
  if (raw.length === 0) return null;
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

export function viewOf(hash: string): View {
  if (hash.startsWith(PROJECT_PREFIX)) return "projects";
  return TABS.find((tab) => hash === `#${tab.id}`)?.id ?? DEFAULT_VIEW;
}

const readRoute = () => ({
  view: viewOf(window.location.hash),
  project: projectOf(window.location.hash),
});

function useRoute(): { view: View; project: string | null } {
  const [route, setRoute] = useState(readRoute);
  useEffect(() => {
    const onHash = () => {
      const next = readRoute();
      setRoute(next);
      if (next.project !== null) window.scrollTo(0, 0);
    };
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);
  return route;
}

function FleetView({
  client,
  localNow,
  usage,
  work,
}: {
  client: Client;
  localNow: number;
  usage: PollState<UsageResponse>;
  work: PollState<WorkResponse>;
}) {
  const fleet = usePoll(client.fleet, FLEET_MS);
  const recent = usePoll(client.recent, RECENT_MS);
  useReportFreshness(RECENT_MS, fleet, recent);
  return (
    <>
      <Banner errors={[fleet, recent, usage]} localNow={localNow} />
      <FleetHeader fleet={fleet.data} />
      <CardGrid>
        {fleet.data ? (
          <Fleet fleet={fleet.data} work={work.data} now={nowOf(fleet, localNow)} />
        ) : (
          <CardColumn span={7}>
            <Loading name="Agents" icon="fleet" domain="fleet" />
          </CardColumn>
        )}
        <CardColumn span={5}>
          {recent.data ? (
            <Recent recent={recent.data} now={nowOf(recent, localNow)} />
          ) : (
            <Loading name="Group messages" icon="message" domain="fleet" />
          )}
          {fleet.data ? (
            <HealthCard health={fleet.data.health} now={nowOf(fleet, localNow)} />
          ) : null}
        </CardColumn>
      </CardGrid>
    </>
  );
}

function UsageView({
  usage,
  limits,
  work,
  localNow,
}: {
  usage: PollState<UsageResponse>;
  limits: PollState<LimitsResponse>;
  work: PollState<WorkResponse>;
  localNow: number;
}) {
  const off = usage.data?.off === true;
  useReportFreshness(off ? LIMITS_MS : USAGE_MS, ...(off ? [limits] : [usage, limits]));
  return (
    <>
      <Banner errors={[usage, limits]} localNow={localNow} />
      <Usage
        usage={usage.data}
        usageNow={nowOf(usage, localNow)}
        limits={limits.data}
        limitsNow={nowOf(limits, localNow)}
        work={work.data}
        workNow={nowOf(work, localNow)}
      />
    </>
  );
}

export function App({ baseUrl = "" }: { baseUrl?: string }) {
  const client = useMemo(
    () => createClient(baseUrl, { pageToken: pageTokenOf(document) }),
    [baseUrl],
  );
  const { view, project } = useRoute();
  const localNow = useLocalNow();

  return <AppScreen client={client} view={view} project={project} localNow={localNow} />;
}

export function AppScreen({
  client,
  view,
  project = null,
  localNow,
  standardsKinds,
}: {
  client: Client;
  view: View;
  project?: string | null;
  localNow: number;
  standardsKinds?: readonly string[];
}) {
  const usage = usePoll(client.usage, USAGE_MS);
  const limits = usePoll(client.limits, LIMITS_MS);
  const standards = usePoll(client.standards, STANDARDS_MS);
  const pulls = usePoll(client.pulls, PULLS_MS);
  const work = usePoll(client.work, WORK_MS, WORK_TIMEOUT_MS);
  const [announcement, setAnnouncement] = useState("");
  const controls = useWaitingControls(client.waiting, work, localNow, setAnnouncement);
  const refresh = useWaitingRefresh(client.waiting, work, pulls, setAnnouncement);
  const waiting =
    badgeText((selectList(work.data) ?? selectTodo(pulls.data, work.data)).total) ?? undefined;
  const board = pulls.data?.pulls;
  const maintainer = board?.ok ? board.data.maintainer : null;
  const [theme, setTheme] = useTheme();
  const [freshness, setFreshness] = useState<PageFreshness | null>(null);
  return (
    <FreshnessContext value={setFreshness}>
      <AppBar
        tabs={TABS.map((tab) => (tab.id === "todo" ? { ...tab, count: waiting } : tab))}
        current={view}
        theme={theme}
        onTheme={setTheme}
        freshness={freshness ? <Freshness {...freshness} now={localNow} /> : null}
      />
      <main className="ui-page" tabIndex={-1}>
        {view === "todo" ? (
          <TodoView
            pulls={pulls}
            work={work}
            localNow={localNow}
            controls={controls}
            refresh={refresh}
          />
        ) : view === "status" ? (
          <StatusView pulls={pulls} work={work} localNow={localNow} maintainer={maintainer} />
        ) : view === "projects" ? (
          <ProjectsView work={work} pulls={pulls} localNow={localNow} selected={project} />
        ) : view === "usage" ? (
          <UsageView usage={usage} limits={limits} work={work} localNow={localNow} />
        ) : view === "standards" ? (
          <StandardsView standards={standards} localNow={localNow} initialKinds={standardsKinds} />
        ) : view === "models" ? (
          <ModelsView client={client} localNow={localNow} />
        ) : view === "prs" ? (
          <PullsView client={client} localNow={localNow} />
        ) : view === "clock" ? (
          <ClockView client={client} localNow={localNow} />
        ) : view === "fleet" ? (
          <FleetView client={client} localNow={localNow} usage={usage} work={work} />
        ) : (
          <HomeView
            client={client}
            localNow={localNow}
            pulls={pulls}
            work={work}
            usage={usage}
            limits={limits}
            standards={standards}
            controls={controls}
          />
        )}
        {controls || refresh ? (
          <span className="ui-hidden" role="status">
            {announcement}
          </span>
        ) : null}
      </main>
    </FreshnessContext>
  );
}
