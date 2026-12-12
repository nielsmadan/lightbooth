import type { ClockAction, ClockLogEntry, Open, OutcomeClass, StartDecision } from "./api";

export interface ClockRun {
  runId: string;
  job: string | null;
  startedAt: number | null;
  finishedAt: number | null;
  exit: number | null;
  durationMs: number | null;
  outcomeClass: Open<OutcomeClass> | null;
}

export interface ClockHold {
  id: string;
  at: number;
  runId: string;
  action: Open<ClockAction>;
  decision: Open<StartDecision>;
  detail: string | null;
}

const HOLD_ACTIONS: ReadonlySet<string> = new Set(["tick", "nudge"]);
const HOLD_DECISIONS: ReadonlySet<string> = new Set(["paused", "unavailable"]);

function eventSeq(id: string): number {
  return Number(/^event:(\d+)$/.exec(id)?.[1] ?? 0);
}

function newestFirst(a: ClockLogEntry, b: ClockLogEntry): number {
  return b.at - a.at || eventSeq(b.id) - eventSeq(a.id);
}

function oldestPerRun(entries: readonly ClockLogEntry[]): Map<string, ClockLogEntry> {
  const found = new Map<string, ClockLogEntry>();
  for (const entry of entries.toSorted((a, b) => newestFirst(b, a))) {
    if (!found.has(entry.runId)) found.set(entry.runId, entry);
  }
  return found;
}

export function groupRuns(entries: readonly ClockLogEntry[]): ClockRun[] {
  const starts = oldestPerRun(entries.filter((e) => e.action === "run-start"));
  const finishes = oldestPerRun(entries.filter((e) => e.action === "run-finish"));
  const anchors = new Map([...finishes, ...starts]);
  return [...anchors]
    .toSorted(([, a], [, b]) => newestFirst(a, b))
    .map(([runId]) => {
      const start = starts.get(runId);
      const finish = finishes.get(runId);
      return {
        runId,
        job: start?.job ?? null,
        startedAt: start?.at ?? null,
        finishedAt: finish?.at ?? null,
        exit: finish?.exit ?? null,
        durationMs: finish?.durationMs ?? null,
        outcomeClass: finish?.outcomeClass ?? null,
      };
    });
}

type HoldEntry = ClockLogEntry & { decision: Open<StartDecision> };

export function isHold(entry: ClockLogEntry): entry is HoldEntry {
  return (
    HOLD_ACTIONS.has(entry.action) &&
    entry.outcome === "paused" &&
    entry.decision !== null &&
    HOLD_DECISIONS.has(entry.decision)
  );
}

export function pauseHolds(entries: readonly ClockLogEntry[]): ClockHold[] {
  const holds = new Map(entries.filter(isHold).map((e) => [e.id, e]));
  return [...holds.values()]
    .toSorted(newestFirst)
    .map(({ id, at, runId, action, decision, detail }) => ({
      id,
      at,
      runId,
      action,
      decision,
      detail,
    }));
}
