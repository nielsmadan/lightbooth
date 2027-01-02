import type { Pull, PullsResponse, WorkResponse, WorkSnapshot } from "../shared/api";
import { legacyProjectCounts, legacyProjectWaitingCount } from "./slimemoldFallback";
import { selectList, selectTodo } from "./todo";
import { hasPlanData, type PlanTask } from "./ui";

type Owner = WorkSnapshot["owners"][number];
type Task = Owner["tasks"][number];

export interface ProjectPull {
  repo: string;
  pull: Pull;
}

export interface StateCount {
  state: string | null;
  count: number;
}

export interface ProjectSummary {
  name: string;
  owner: string | null;
  sessionState: string | null;
  repos: string[] | null;
  nowTasks: { key: string; title: string }[];
  counts: {
    inProgress: number | null;
    blocked: number | null;
    notStarted: number | null;
    byState: StateCount[] | null;
  };
  openPulls: ProjectPull[] | null;
  waitingCount: number | null;
  waitingComplete: boolean;
  noPlan: boolean;
  tasks: PlanTask[];
}

export interface ProjectsViewData {
  available: boolean;
  plansAvailable: boolean;
  projects: ProjectSummary[];
  maintainer: string | null;
}

const isOpenPull = (state: string): boolean => state === "open" || state === "draft";

export function selectProjects(
  work: WorkSnapshot,
  pulls: PullsResponse | null = null,
): ProjectsViewData {
  const plansAvailable = hasPlanData(work);
  if (work.projects == null) {
    return {
      available: false,
      plansAvailable,
      projects: [],
      maintainer: pulls?.pulls.ok ? pulls.pulls.data.maintainer : null,
    };
  }

  const workResponse: WorkResponse = {
    serverTime: "",
    work: { ok: true, data: work, fetchedAt: "", warnings: [], stale: null },
  };
  const list = selectList(workResponse);
  const todo = list ? null : selectTodo(pulls, workResponse);
  const snoozed = new Set(
    list?.snoozed?.filter(({ kind }) => kind === "task").map(({ key }) => key),
  );
  const ownersByName = new Map(work.owners.map((owner) => [owner.name, owner]));
  const allTasks: Task[] = [...work.owners.flatMap((owner) => owner.tasks), ...work.unowned.tasks];
  const pullsBoard = pulls?.pulls.ok ? pulls.pulls.data : null;
  const pullsByRepo = new Map(
    (pullsBoard?.repos ?? []).map((entry) => [
      entry.repo,
      entry.pulls.filter((pull) => isOpenPull(pull.state)),
    ]),
  );

  const summaries: ProjectSummary[] = work.projects.map((project) => {
    const owner = project.owner ? ownersByName.get(project.owner) : undefined;
    const projectTasks = allTasks.filter((task) => task.project === project.name);
    const repoSet = project.repos ? new Set(project.repos) : null;
    const inProgressTasks = projectTasks.filter((task) => task.phase === "in_progress");

    const fallbackCounts = legacyProjectCounts(projectTasks);
    const rawCounts = project.counts;
    const counts =
      rawCounts === undefined
        ? fallbackCounts
        : rawCounts === null
          ? { inProgress: null, blocked: null, notStarted: null, byState: null }
          : {
              inProgress:
                rawCounts.inProgress === undefined
                  ? fallbackCounts.inProgress
                  : rawCounts.inProgress,
              blocked: rawCounts.blocked === undefined ? fallbackCounts.blocked : rawCounts.blocked,
              notStarted:
                rawCounts.notStarted === undefined
                  ? fallbackCounts.notStarted
                  : rawCounts.notStarted,
              byState: rawCounts.byState === undefined ? fallbackCounts.byState : rawCounts.byState,
            };

    const openPulls: ProjectPull[] | null =
      project.repos === null || pullsBoard === null
        ? null
        : project.repos.flatMap((repo) =>
            (pullsByRepo.get(repo) ?? []).map((pull) => ({ repo, pull })),
          );

    const waitingCount =
      project.waitingCount === undefined
        ? legacyProjectWaitingCount(
            list ? list.items : null,
            todo ? todo.pulls.rows.map(({ repo }) => repo) : null,
            projectTasks,
            repoSet,
          )
        : project.waitingCount;
    const waitingComplete =
      waitingCount === null
        ? false
        : project.waitingComplete === undefined
          ? true
          : (project.waitingComplete ?? false);

    const planTasks: PlanTask[] = projectTasks.map((task) => ({
      key: task.key,
      title: task.title,
      state: task.state,
      phase: task.phase,
      step: task.step,
      project: task.project,
      waitsFor: task.waitsFor,
      pullState: task.pullState,
      forMaintainer: task.forMaintainer,
      snoozed: task.forMaintainer && snoozed.has(task.key),
    }));

    return {
      name: project.name,
      owner: project.owner,
      sessionState: owner?.session?.state ?? null,
      repos: project.repos,
      nowTasks: inProgressTasks.map(({ key, title }) => ({ key, title })),
      counts,
      openPulls,
      waitingCount,
      waitingComplete,
      noPlan:
        plansAvailable &&
        projectTasks.length > 0 &&
        projectTasks.every((task) => typeof task.step !== "number"),
      tasks: planTasks,
    };
  });

  const sorted = summaries.toSorted(
    (a, b) =>
      Number((b.waitingCount ?? 0) > 0) - Number((a.waitingCount ?? 0) > 0) ||
      Number((b.counts.inProgress ?? 0) > 0) - Number((a.counts.inProgress ?? 0) > 0) ||
      a.name.localeCompare(b.name),
  );

  return {
    available: true,
    plansAvailable,
    projects: sorted,
    maintainer: pullsBoard?.maintainer ?? null,
  };
}
