import type { PullsResponse, WorkResponse, WorkSnapshot } from "../shared/api";
import { Part } from "./Part";
import { PullRow } from "./Pulls";
import { PhasePill, phaseRail, plural } from "./pills";
import { type ProjectSummary, selectProjects } from "./projectsData";
import { Banner, Loading, nowOf, useReportFreshness } from "./shell";
import { knownText } from "./todo";
import {
  Card,
  CardColumn,
  CardGrid,
  Chip,
  ChipList,
  EmptyState,
  Icon,
  PageHeader,
  Pill,
  Plan,
  Row,
  RowList,
  Stat,
} from "./ui";
import type { PollState } from "./usePoll";

const MAX_TILE_NOW = 2;

const projectHref = (name: string) => `#projects/${encodeURIComponent(name)}`;

const formatStateCount = (state: string | null, count: number): string =>
  `${count} ${state ? state.replaceAll("_", " ") : "state unknown"}`;

function waitingValue(
  project: Pick<ProjectSummary, "waitingCount" | "waitingComplete">,
): string | null {
  if (project.waitingCount === null) return null;
  return knownText({ count: project.waitingCount, complete: project.waitingComplete });
}

function projectChips(project: ProjectSummary) {
  const { counts, openPulls, waitingCount, waitingComplete, noPlan } = project;
  return [
    project.owner ? (
      <Chip key="owner" icon="user">
        {project.owner}
      </Chip>
    ) : null,
    waitingCount === null || (waitingCount === 0 && !waitingComplete) ? (
      <Chip key="waiting" icon="bell">
        — waiting for you
      </Chip>
    ) : waitingCount > 0 ? (
      <Chip key="waiting" icon="bell" tone="attention">
        {waitingComplete ? waitingCount : `${waitingCount}+`} waiting for you
      </Chip>
    ) : null,
    counts.inProgress === null ? (
      <Chip key="inProgress" icon="play">
        — in progress
      </Chip>
    ) : counts.inProgress > 0 ? (
      <Chip key="inProgress" icon="play" tone="info">
        {counts.inProgress} in progress
      </Chip>
    ) : null,
    ...(counts.byState ?? []).map(({ state, count }) => (
      <Chip key={state === null ? "state-null" : `state:${state}`} icon="task">
        {formatStateCount(state, count)}
      </Chip>
    )),
    counts.blocked === null ? (
      <Chip key="blocked" icon="pause">
        — blocked
      </Chip>
    ) : counts.blocked > 0 ? (
      <Chip key="blocked" icon="pause" tone="warn">
        {counts.blocked} blocked
      </Chip>
    ) : null,
    openPulls === null ? (
      <Chip key="pulls" icon="pull">
        {project.repos === null ? "repos unavailable" : "— open PRs"}
      </Chip>
    ) : openPulls.length > 0 ? (
      <Chip key="pulls" icon="pull">
        {plural(openPulls.length, "open PR")}
      </Chip>
    ) : null,
    noPlan ? (
      <Chip key="noPlan" icon="alert" tone="warn">
        no plan
      </Chip>
    ) : null,
  ].filter((item) => item !== null);
}

function ProjectTile({ project }: { project: ProjectSummary }) {
  const tone =
    (project.waitingCount ?? 0) > 0
      ? "attention"
      : (project.counts.inProgress ?? 0) > 0
        ? "info"
        : phaseRail(project.sessionState ?? undefined);
  const chips = projectChips(project);
  const shownNow = project.nowTasks.slice(0, MAX_TILE_NOW);
  const extraNow = project.nowTasks.length - shownNow.length;
  return (
    <a className="ui-project-tile" href={projectHref(project.name)} data-rail={tone}>
      <div className="ui-project-tile-head">
        <span className="ui-project-tile-name">{project.name}</span>
        {project.sessionState ? (
          <PhasePill phase={project.sessionState} />
        ) : project.owner ? (
          <Pill icon="unknown">Session unknown</Pill>
        ) : null}
      </div>
      <div className="ui-project-tile-now">
        {shownNow.length > 0 ? (
          <>
            {shownNow.map((task, index) => (
              <span
                // biome-ignore lint/suspicious/noArrayIndexKey: task keys may repeat across projects
                key={`${task.key}-${index}`}
                className="ui-project-tile-task"
              >
                <Icon name="play" size={12} />
                <span className="ui-project-tile-task-title">{task.title}</span>
              </span>
            ))}
            {extraNow > 0 ? <span className="ui-project-tile-more">+{extraNow} more</span> : null}
          </>
        ) : (
          <span className="ui-project-tile-idle">
            {project.tasks.length === 0 ? "No open tasks" : "Nothing in progress"}
          </span>
        )}
      </div>
      <div className="ui-project-tile-meta">
        <ChipList>{chips.length > 0 ? chips : <Chip>quiet</Chip>}</ChipList>
      </div>
    </a>
  );
}

function ProjectDetail({
  project,
  plansAvailable,
  now,
  maintainer,
}: {
  project: ProjectSummary;
  plansAvailable: boolean;
  now: number;
  maintainer: string | null;
}) {
  return (
    <>
      <div className="ui-project-crumb">
        <a className="ui-project-back" href="#projects">
          <Icon name="undo" size={14} />
          All projects
        </a>
      </div>
      <PageHeader
        title={project.name}
        icon="repo"
        domain="tasks"
        summary={
          project.owner
            ? `Lead: ${project.owner}${project.sessionState ? ` (${project.sessionState})` : ""}`
            : "No lead assigned"
        }
        stats={
          <>
            <Stat
              icon="bell"
              value={waitingValue(project)}
              label="Waiting for you"
              tone={(project.waitingCount ?? 0) > 0 ? "attention" : undefined}
            />
            <Stat icon="play" value={project.counts.inProgress} label="In progress" />
            <Stat
              icon="task"
              value={project.counts.notStarted}
              label="Not started"
              detail={
                project.counts.byState && project.counts.byState.length > 0
                  ? project.counts.byState
                      .map(({ state, count }) => formatStateCount(state, count))
                      .join(" · ")
                  : undefined
              }
            />
            <Stat
              icon="pause"
              value={project.counts.blocked}
              label="Blocked"
              tone={(project.counts.blocked ?? 0) > 0 ? "warn" : undefined}
            />
            <Stat
              icon="pull"
              value={project.openPulls === null ? null : project.openPulls.length}
              label="Open PRs"
              unknownHint={
                project.repos === null
                  ? "Repositories could not be read"
                  : "Pull requests not loaded"
              }
            />
          </>
        }
      />
      <CardGrid>
        <CardColumn span={8}>
          <Card title="Plan" icon="todo" domain="tasks" count={project.tasks.length}>
            <Plan
              tasks={project.tasks}
              available={plansAvailable}
              emptyText="No open tasks in this project"
            />
          </Card>
          {project.openPulls && project.openPulls.length > 0 ? (
            <Card
              title="Open pull requests"
              icon="pull"
              domain="prs"
              count={project.openPulls.length}
            >
              <RowList>
                {project.openPulls.map(({ repo, pull }) => (
                  <PullRow
                    key={`${repo}-${pull.number}`}
                    row={{ repo, displayRepo: repo, pull }}
                    now={now}
                    maintainer={maintainer}
                  />
                ))}
              </RowList>
            </Card>
          ) : null}
        </CardColumn>
        <CardColumn span={4}>
          <Card
            title="Repositories"
            icon="repo"
            domain="fleet"
            count={project.repos?.length ?? null}
          >
            {project.repos === null ? (
              <EmptyState tick={false}>Repositories could not be read</EmptyState>
            ) : project.repos.length === 0 ? (
              <EmptyState tick={false}>No repositories configured</EmptyState>
            ) : (
              <RowList>
                {project.repos.map((repo) => (
                  <Row
                    key={repo}
                    icon="repo"
                    title={<code className="ui-mono">{repo}</code>}
                    href={`https://github.com/${repo}`}
                  />
                ))}
              </RowList>
            )}
          </Card>
          {project.owner ? (
            <Card title="Lead" icon="user" domain="fleet">
              <RowList>
                <Row
                  icon="user"
                  tone={phaseRail(project.sessionState ?? undefined)}
                  title={project.owner}
                  pill={
                    project.sessionState ? (
                      <PhasePill phase={project.sessionState} />
                    ) : (
                      <Pill icon="unknown">Session unknown</Pill>
                    )
                  }
                />
              </RowList>
            </Card>
          ) : null}
        </CardColumn>
      </CardGrid>
    </>
  );
}

export function Projects({
  work,
  pulls = null,
  now,
  selected = null,
}: {
  work: WorkSnapshot;
  pulls?: PullsResponse | null;
  now: number;
  selected?: string | null;
}) {
  const data = selectProjects(work, pulls);

  if (!data.available) {
    return (
      <>
        <PageHeader
          title="Projects"
          icon="repo"
          domain="tasks"
          summary="Projects and their plans"
        />
        <Card title="Projects" icon="repo" domain="tasks">
          <EmptyState tick={false}>Projects and plans are not available yet</EmptyState>
        </Card>
      </>
    );
  }

  if (selected !== null) {
    const project = data.projects.find((entry) => entry.name === selected);
    if (!project) {
      return (
        <>
          <div className="ui-project-crumb">
            <a className="ui-project-back" href="#projects">
              <Icon name="undo" size={14} />
              All projects
            </a>
          </div>
          <PageHeader title={selected} icon="repo" domain="tasks" summary="Project not found" />
          <Card title="Project" icon="repo" domain="tasks">
            <EmptyState tick={false}>No project named {selected}</EmptyState>
          </Card>
        </>
      );
    }
    return (
      <ProjectDetail
        project={project}
        plansAvailable={data.plansAvailable}
        now={now}
        maintainer={data.maintainer}
      />
    );
  }

  const activeKnown = data.projects.every((p) => p.counts.inProgress !== null);
  const activeCount = activeKnown
    ? data.projects.filter((p) => (p.counts.inProgress ?? 0) > 0).length
    : null;
  const waitingKnown = data.projects.every((p) => p.waitingCount !== null);
  const waitingAllComplete = waitingKnown && data.projects.every((p) => p.waitingComplete);
  const waitingTotal = waitingKnown
    ? data.projects.reduce((sum, p) => sum + (p.waitingCount ?? 0), 0)
    : null;
  const waitingTotalValue =
    waitingTotal === null ? null : knownText({ count: waitingTotal, complete: waitingAllComplete });

  return (
    <>
      <PageHeader
        title="Projects"
        icon="repo"
        domain="tasks"
        summary={
          activeCount === null
            ? `${plural(data.projects.length, "project")}, active unknown`
            : `${plural(data.projects.length, "project")}, ${activeCount} active`
        }
        stats={
          <>
            <Stat icon="repo" value={data.projects.length} label="Projects" />
            <Stat icon="play" value={activeCount} label="Active" />
            <Stat
              icon="bell"
              value={waitingTotalValue}
              label="Waiting for you in these projects"
              tone={(waitingTotal ?? 0) > 0 ? "attention" : undefined}
            />
          </>
        }
      />
      {data.projects.length === 0 ? (
        <Card title="Projects" icon="repo" domain="tasks" count={0}>
          <EmptyState tick={false}>No projects reported</EmptyState>
        </Card>
      ) : (
        <div className="ui-project-grid">
          {data.projects.map((project) => (
            <ProjectTile key={project.name} project={project} />
          ))}
        </div>
      )}
    </>
  );
}

export function ProjectsView({
  work,
  pulls,
  localNow,
  selected = null,
}: {
  work: PollState<WorkResponse>;
  pulls: PollState<PullsResponse>;
  localNow: number;
  selected?: string | null;
}) {
  const polls = [work, pulls];
  useReportFreshness(30_000, ...polls);
  return (
    <>
      <Banner errors={polls} localNow={localNow} />
      {work.data?.work.ok ? (
        <Part part={work.data.work} now={nowOf(work, localNow)}>
          {(data) => (
            <Projects
              work={data}
              pulls={pulls.data}
              now={nowOf(work, localNow)}
              selected={selected}
            />
          )}
        </Part>
      ) : (
        <>
          <PageHeader
            title="Projects"
            icon="repo"
            domain="tasks"
            summary="Projects and their plans"
          />
          {work.data ? (
            <Card title="Projects" icon="repo" domain="tasks">
              <Part part={work.data.work} now={nowOf(work, localNow)}>
                {() => null}
              </Part>
            </Card>
          ) : (
            <Loading name="Projects" icon="repo" domain="tasks" />
          )}
        </>
      )}
    </>
  );
}
