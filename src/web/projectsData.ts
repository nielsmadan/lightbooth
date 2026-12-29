import type { Pull, PullsResponse, WorkResponse, WorkSnapshot } from "../shared/api";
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
    inProgress: number;
    blocked: number;
    notStarted: number;
    byState: StateCount[];
  };
  openPulls: ProjectPull[] | null;
  waitingCount: number;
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

const pullRepoOfKey = (key: string): string | null => {
  const hash = key.indexOf("#");
  return hash > 0 ? key.slice(0, hash) : null;
};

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
    const taskKeys = new Set(projectTasks.map((task) => task.key));
    const repoSet = project.repos ? new Set(project.repos) : null;

    const inProgressTasks = projectTasks.filter((task) => task.phase === "in_progress");
    const blockedCount = projectTasks.filter((task) => task.phase === "blocked").length;
    const notStartedTasks = projectTasks.filter(
      (task) => task.phase !== "in_progress" && task.phase !== "blocked",
    );
    const stateTotals = new Map<string | null, number>();
    for (const task of notStartedTasks) {
      stateTotals.set(task.state, (stateTotals.get(task.state) ?? 0) + 1);
    }
    const byState: StateCount[] = [...stateTotals.entries()]
      .map(([state, count]) => ({ state, count }))
      .toSorted((a, b) => {
        if (b.count !== a.count) return b.count - a.count;
        if (a.state === null) return 1;
        if (b.state === null) return -1;
        return a.state.localeCompare(b.state);
      });

    const openPulls: ProjectPull[] | null =
      project.repos === null || pullsBoard === null
        ? null
        : project.repos.flatMap((repo) =>
            (pullsByRepo.get(repo) ?? []).map((pull) => ({ repo, pull })),
          );

    let waitingCount = 0;
    if (list) {
      waitingCount = list.items.filter(({ item, onHold }) => {
        if (onHold) return false;
        if (item.kind === "pull") {
          const repo = pullRepoOfKey(item.key);
          return repo !== null && (repoSet?.has(repo) ?? false);
        }
        return taskKeys.has(item.key);
      }).length;
    } else {
      const waitingTasks = projectTasks.filter(
        (task) => task.forMaintainer && task.phase !== "blocked",
      ).length;
      const waitingPulls =
        repoSet === null || todo === null
          ? 0
          : todo.pulls.rows.filter(({ repo }) => repoSet.has(repo)).length;
      waitingCount = waitingTasks + waitingPulls;
    }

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
      counts: {
        inProgress: inProgressTasks.length,
        blocked: blockedCount,
        notStarted: notStartedTasks.length,
        byState,
      },
      openPulls,
      waitingCount,
      noPlan:
        plansAvailable &&
        projectTasks.length > 0 &&
        projectTasks.every((task) => typeof task.step !== "number"),
      tasks: planTasks,
    };
  });

  const sorted = summaries.toSorted(
    (a, b) =>
      Number(b.waitingCount > 0) - Number(a.waitingCount > 0) ||
      Number(b.counts.inProgress > 0) - Number(a.counts.inProgress > 0) ||
      a.name.localeCompare(b.name),
  );

  return {
    available: true,
    plansAvailable,
    projects: sorted,
    maintainer: pullsBoard?.maintainer ?? null,
  };
}
