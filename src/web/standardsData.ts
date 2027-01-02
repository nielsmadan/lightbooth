import type {
  StandardDef,
  StandardProject,
  StandardProjectTotals,
  StandardResult,
  StandardsSnapshot,
} from "../shared/api";
import {
  legacyIsStaleResult,
  legacyProjectTotals,
  legacyStandardsTotals,
} from "./slimemoldFallback";

export const ALL_KIND = "all";

export type ProjectSummary = StandardProjectTotals;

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
  if (result.stale !== undefined) return result.stale ?? false;
  return legacyIsStaleResult(result, staleAfterDays, now);
}

export function resultFor(project: StandardProject, standardId: string): StandardResult | null {
  return project.results.find((result) => result.standard === standardId) ?? null;
}

export function projectSummary(
  project: StandardProject,
  standards: readonly StandardDef[],
  staleAfterDays: number,
  now: number,
  useTotals = true,
): ProjectSummary | null {
  if (useTotals && project.totals !== undefined) return project.totals;
  return legacyProjectTotals(project, standards, (result) =>
    isStaleResult(result, staleAfterDays, now),
  );
}

export function sortProjects(
  projects: readonly StandardProject[],
  standards: readonly StandardDef[],
  staleAfterDays: number,
  now: number,
  useTotals = true,
): { project: StandardProject; summary: ProjectSummary | null }[] {
  return projects
    .map((project) => ({
      project,
      summary: projectSummary(project, standards, staleAfterDays, now, useTotals),
    }))
    .toSorted(
      (a, b) =>
        Number(b.summary !== null) - Number(a.summary !== null) ||
        (b.summary?.problems ?? 0) - (a.summary?.problems ?? 0) ||
        (b.summary?.differs ?? 0) - (a.summary?.differs ?? 0) ||
        (b.summary?.unchecked ?? 0) - (a.summary?.unchecked ?? 0) ||
        (b.summary?.old ?? 0) - (a.summary?.old ?? 0) ||
        a.project.name.localeCompare(b.project.name),
    );
}

export function standardsTotals(snapshot: StandardsSnapshot, now: number): StandardsTotals | null {
  if (snapshot.totals !== undefined) {
    if (snapshot.totals === null) return null;
    return {
      differences: snapshot.totals.differs,
      affectedProjects: snapshot.totals.affectedProjects,
      unchecked: snapshot.totals.unchecked,
      old: snapshot.totals.old,
      totalProjects: snapshot.totals.totalProjects,
    };
  }
  return legacyStandardsTotals(
    snapshot,
    (project) =>
      projectSummary(project, snapshot.standards, snapshot.staleAfterDays, now, true) ??
      legacyProjectTotals(project, snapshot.standards, (result) =>
        isStaleResult(result, snapshot.staleAfterDays, now),
      ),
  );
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
