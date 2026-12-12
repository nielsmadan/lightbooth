import type { ClockLogEntry, ClockLogPage, SourceError } from "../shared/api";

export interface PageNote {
  fetchedAt: string;
  warnings: string[];
  stale: SourceError | null;
}

export interface LoadedLog {
  kept: ClockLogEntry[];
  cursor: string | null | undefined;
  notes: PageNote[];
  rejected: string | null;
}

export function mergeEntries(
  kept: readonly ClockLogEntry[],
  incoming: readonly ClockLogEntry[],
): ClockLogEntry[] {
  return [...new Map([...kept, ...incoming].map((e) => [e.id, e])).values()];
}

export function olderCursor(
  loaded: string | null | undefined,
  firstPage: string | null,
): string | null {
  return loaded === undefined ? firstPage : loaded;
}

export function startLog(first: ClockLogPage | null): LoadedLog {
  return { kept: first?.entries ?? [], cursor: undefined, notes: [], rejected: null };
}

export function isDisjoint(
  kept: readonly ClockLogEntry[],
  incoming: readonly ClockLogEntry[],
): boolean {
  const ids = new Set(kept.map((e) => e.id));
  return kept.length > 0 && !incoming.some((e) => ids.has(e.id));
}

export function restartsOn(log: LoadedLog, first: ClockLogPage): boolean {
  return log.rejected !== null
    ? first.nextBefore !== log.rejected
    : isDisjoint(log.kept, first.entries);
}

export function firstPageArrived(log: LoadedLog, first: ClockLogPage): LoadedLog {
  if (restartsOn(log, first)) return startLog(first);
  return { ...log, kept: mergeEntries(log.kept, first.entries) };
}

export function olderPageLoaded(log: LoadedLog, page: ClockLogPage, note: PageNote): LoadedLog {
  const noted = note.warnings.length > 0 || note.stale !== null;
  return {
    ...log,
    kept: mergeEntries(log.kept, page.entries),
    cursor: page.nextBefore,
    notes: noted ? [...log.notes, note] : log.notes,
  };
}

export function awaitFresh(log: LoadedLog, rejected: string): LoadedLog {
  return { ...log, rejected };
}

export function nextCursor(log: LoadedLog, first: ClockLogPage | null): string | null {
  return log.rejected !== null ? null : olderCursor(log.cursor, first?.nextBefore ?? null);
}
