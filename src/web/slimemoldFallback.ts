// Fallback rules for Slime Mold builds before 0.7.0; remove after one release.
import type {
  StandardDef,
  StandardProject,
  StandardProjectTotals,
  StandardResult,
  StandardsSnapshot,
  WorkSnapshot,
} from "../shared/api";
import type { ListedItem, WaitingEntry, WaitingGroupKey } from "./todo";

type Task = WorkSnapshot["owners"][number]["tasks"][number];

const DAY_MS = 86_400_000;

export function legacyClassifyWaiting(
  item: WaitingEntry,
  blocked: (key: string) => boolean,
): ListedItem {
  if (item.kind === "pull") return { item, group: "prs", onHold: false };
  const needs = item.needs ?? null;
  if (needs === "parked") return { item, group: null, onHold: true };
  if (needs === "confirm") return { item, group: "confirm", onHold: false };
  if (needs === "decision") return { item, group: "decisions", onHold: false };
  if (needs === null && item.kind === "task" && blocked(item.key)) {
    return { item, group: null, onHold: true };
  }
  return { item, group: "actions", onHold: false };
}

export function legacyWaitingCounts(items: readonly ListedItem[]): {
  counts: Record<WaitingGroupKey, number>;
  onHoldCount: number;
  waitingCount: number;
} {
  const counts: Record<WaitingGroupKey, number> = { prs: 0, decisions: 0, actions: 0, confirm: 0 };
  let onHoldCount = 0;
  for (const entry of items) {
    if (entry.onHold) onHoldCount += 1;
    else counts[entry.group] += 1;
  }
  return { counts, onHoldCount, waitingCount: items.length - onHoldCount };
}

export function legacyProjectCounts(projectTasks: readonly Task[]): {
  inProgress: number;
  blocked: number;
  notStarted: number;
  byState: { state: string | null; count: number }[];
} {
  const inProgress = projectTasks.filter((task) => task.phase === "in_progress").length;
  const blocked = projectTasks.filter((task) => task.phase === "blocked").length;
  const notStartedTasks = projectTasks.filter(
    (task) => task.phase !== "in_progress" && task.phase !== "blocked",
  );
  const stateTotals = new Map<string | null, number>();
  for (const task of notStartedTasks) {
    stateTotals.set(task.state, (stateTotals.get(task.state) ?? 0) + 1);
  }
  const byState = [...stateTotals.entries()]
    .map(([state, count]) => ({ state, count }))
    .toSorted((a, b) => {
      if (b.count !== a.count) return b.count - a.count;
      if (a.state === null) return 1;
      if (b.state === null) return -1;
      return a.state.localeCompare(b.state);
    });
  return { inProgress, blocked, notStarted: notStartedTasks.length, byState };
}

const pullRepoOfKey = (key: string): string | null => {
  const hash = key.indexOf("#");
  return hash > 0 ? key.slice(0, hash) : null;
};

export function legacyProjectWaitingCount(
  listItems: readonly ListedItem[] | null,
  fallbackPullRepos: readonly string[] | null,
  projectTasks: readonly Task[],
  repoSet: ReadonlySet<string> | null,
): number {
  if (listItems) {
    const taskKeys = new Set(projectTasks.map((task) => task.key));
    return listItems.filter(({ item, onHold }) => {
      if (onHold) return false;
      if (item.kind === "pull") {
        const repo = pullRepoOfKey(item.key);
        return repo !== null && (repoSet?.has(repo) ?? false);
      }
      return taskKeys.has(item.key);
    }).length;
  }
  const waitingTasks = projectTasks.filter(
    (task) => task.forMaintainer && task.phase !== "blocked",
  ).length;
  const waitingPulls =
    repoSet === null || fallbackPullRepos === null
      ? 0
      : fallbackPullRepos.filter((repo) => repoSet.has(repo)).length;
  return waitingTasks + waitingPulls;
}

export function legacyIsStaleResult(
  result: StandardResult,
  staleAfterDays: number,
  now: number,
): boolean {
  if (result.status === "not_applicable" || result.checkedAt === null) return false;
  return now - result.checkedAt * 1000 > staleAfterDays * DAY_MS;
}

export function legacyProjectTotals(
  project: StandardProject,
  standards: readonly StandardDef[],
  isStale: (result: StandardResult) => boolean,
): StandardProjectTotals {
  let differs = 0;
  let unchecked = 0;
  let old = 0;
  let follows = 0;
  let exception = 0;
  let notApplicable = 0;
  for (const standard of standards) {
    const result = project.results.find((entry) => entry.standard === standard.id) ?? null;
    if (result === null || result.status === "unchecked") {
      unchecked += 1;
      continue;
    }
    if (result.status === "differs") differs += 1;
    else if (result.status === "follows") follows += 1;
    else if (result.status === "exception") exception += 1;
    else if (result.status === "not_applicable") notApplicable += 1;
    if (isStale(result)) old += 1;
  }
  return {
    differs,
    unchecked,
    old,
    follows,
    exception,
    notApplicable,
    problems: differs + unchecked + old,
  };
}

export function legacyStandardsTotals(
  snapshot: StandardsSnapshot,
  summarize: (project: StandardProject) => StandardProjectTotals,
): {
  differences: number;
  affectedProjects: number;
  unchecked: number;
  old: number;
  totalProjects: number;
} {
  let differences = 0;
  let affectedProjects = 0;
  let unchecked = 0;
  let old = 0;
  for (const project of snapshot.projects) {
    const summary = summarize(project);
    differences += summary.differs;
    if (summary.differs > 0) affectedProjects += 1;
    unchecked += summary.unchecked;
    old += summary.old;
  }
  return {
    differences,
    affectedProjects,
    unchecked,
    old,
    totalProjects: snapshot.projects.length,
  };
}
