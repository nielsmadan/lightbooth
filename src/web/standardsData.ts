import type {
  StandardDef,
  StandardProject,
  StandardResult,
  StandardsSnapshot,
} from "../shared/api";

const DAY_MS = 86_400_000;

export const ALL_KIND = "all";

export interface ProjectSummary {
  differs: number;
  unchecked: number;
  old: number;
  follows: number;
  exception: number;
  notApplicable: number;
  problems: number;
}

export interface StandardsTotals {
  differences: number;
  affectedProjects: number;
  unchecked: number;
  old: number;
  totalProjects: number;
}

export function isUnconfigured(snapshot: StandardsSnapshot): boolean {
  return snapshot.standards.length === 0 && snapshot.projects.length === 0;
}

export function availableKinds(projects: readonly StandardProject[]): string[] {
  const kinds = new Set<string>();
  for (const project of projects) {
    for (const kind of project.kinds) {
      if (kind !== ALL_KIND) kinds.add(kind);
    }
  }
  return [...kinds].toSorted((a, b) => a.localeCompare(b));
}

export function filterProjects(
  projects: readonly StandardProject[],
  selectedKinds: ReadonlySet<string>,
): StandardProject[] {
  if (selectedKinds.size === 0) return [...projects];
  return projects.filter((project) => project.kinds.some((kind) => selectedKinds.has(kind)));
}

export function filterStandards(
  standards: readonly StandardDef[],
  selectedKinds: ReadonlySet<string>,
): StandardDef[] {
  if (selectedKinds.size === 0) return [...standards];
  return standards.filter(
    (standard) =>
      standard.kinds.includes(ALL_KIND) || standard.kinds.some((kind) => selectedKinds.has(kind)),
  );
}

export function isStaleResult(
  result: StandardResult,
  staleAfterDays: number,
  now: number,
): boolean {
  if (result.status === "not_applicable" || result.checkedAt === null) return false;
  return now - result.checkedAt * 1000 > staleAfterDays * DAY_MS;
}

export function resultFor(project: StandardProject, standardId: string): StandardResult | null {
  return project.results.find((result) => result.standard === standardId) ?? null;
}

export function projectSummary(
  project: StandardProject,
  standards: readonly StandardDef[],
  staleAfterDays: number,
  now: number,
): ProjectSummary {
  let differs = 0;
  let unchecked = 0;
  let old = 0;
  let follows = 0;
  let exception = 0;
  let notApplicable = 0;
  for (const standard of standards) {
    const result = resultFor(project, standard.id);
    if (result === null || result.status === "unchecked") {
      unchecked += 1;
      continue;
    }
    if (result.status === "differs") differs += 1;
    else if (result.status === "follows") follows += 1;
    else if (result.status === "exception") exception += 1;
    else if (result.status === "not_applicable") notApplicable += 1;
    if (isStaleResult(result, staleAfterDays, now)) old += 1;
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

export function sortProjects(
  projects: readonly StandardProject[],
  standards: readonly StandardDef[],
  staleAfterDays: number,
  now: number,
): { project: StandardProject; summary: ProjectSummary }[] {
  return projects
    .map((project) => ({
      project,
      summary: projectSummary(project, standards, staleAfterDays, now),
    }))
    .toSorted(
      (a, b) =>
        b.summary.problems - a.summary.problems ||
        b.summary.differs - a.summary.differs ||
        b.summary.unchecked - a.summary.unchecked ||
        b.summary.old - a.summary.old ||
        a.project.name.localeCompare(b.project.name),
    );
}

export function standardsTotals(snapshot: StandardsSnapshot, now: number): StandardsTotals {
  let differences = 0;
  let affectedProjects = 0;
  let unchecked = 0;
  let old = 0;
  for (const project of snapshot.projects) {
    const summary = projectSummary(project, snapshot.standards, snapshot.staleAfterDays, now);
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

export function shortAge(seconds: number | null, now: number): string | null {
  if (seconds === null) return null;
  const elapsedSeconds = Math.max(0, Math.floor((now - seconds * 1000) / 1000));
  if (elapsedSeconds < 60) return "<1 min";
  const minutes = Math.floor(elapsedSeconds / 60);
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return `${hours} h`;
  return `${Math.floor(hours / 24)} d`;
}
