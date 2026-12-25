import type {
  ClockResponse,
  FleetResponse,
  Open,
  Phase,
  PullsResponse,
  SessionView,
  StewardView,
  WorkResponse,
} from "../shared/api";
import { forYou, hasUnreadRepos, isActive, pullRows, type Row } from "./pullRows";
import { isUntitled, sessionTitle, untitledStart } from "./sessionTitle";
import {
  isUnknown,
  type ListedItem,
  type Tally,
  type Todo,
  type TodoTask,
  tallyText,
  type WaitingList,
} from "./todo";

const DAY_MS = 86_400_000;
const UNKNOWN: Tally = { count: 0, complete: false };

const newestFirst = (a: number, b: number) => b - a;

export function blockedTasks(part: WorkResponse["work"] | null): Tally {
  if (!part?.ok) return UNKNOWN;
  const { owners, unowned, sources } = part.data;
  const counts = [...owners.map((owner) => owner.counts.blocked), unowned.counts.blocked];
  return {
    count: counts.reduce<number>((sum, count) => sum + (count ?? 0), 0),
    complete: sources.tasks?.status === "ok" && counts.every((count) => count !== null),
  };
}

export interface PullCounts {
  open: Tally;
  others: Tally;
  merged: Tally;
}

export function pullCounts(part: PullsResponse["pulls"] | null, now: number): PullCounts {
  if (!part?.ok) return { open: UNKNOWN, others: UNKNOWN, merged: UNKNOWN };
  const rows = pullRows(part.data);
  const complete = !hasUnreadRepos(part.data, part.warnings);
  const tally = (matches: (row: Row) => boolean): Tally => ({
    count: rows.filter(matches).length,
    complete,
  });
  return {
    open: tally(isActive),
    others: tally((row) => isActive(row) && !forYou(row.pull, part.data.maintainer)),
    merged: tally(
      ({ pull }) =>
        pull.state === "merged" && pull.mergedAt !== null && pull.mergedAt * 1000 > now - DAY_MS,
    ),
  };
}

type SessionState = "working" | "idle" | "notRunning" | "other";

export interface RecentSession {
  name: string;
  untitledStart: string | null;
  meta: (string | null)[];
  session: SessionView;
}

export interface SessionCounts {
  total: Tally;
  working: Tally;
  idle: Tally;
  notRunning: Tally;
  other: Tally;
  recent: RecentSession[];
}

const phaseState = (phase: Open<Phase>): SessionState =>
  phase === "working" ? "working" : phase === "idle" ? "idle" : "other";

function stewardState({ session, bindingState }: StewardView): SessionState {
  if (session) return phaseState(session.phase);
  return bindingState === null || bindingState === "failed" ? "notRunning" : "other";
}

export function sessionCounts(fleet: FleetResponse | null): SessionCounts {
  const stewards = fleet?.stewards.ok ? fleet.stewards.data : [];
  const others = fleet?.otherSessions.ok ? fleet.otherSessions.data : [];
  const complete =
    fleet !== null &&
    [fleet.stewards, fleet.otherSessions].every((part) => part.ok && part.warnings.length === 0);
  const states = [...stewards.map(stewardState), ...others.map(({ phase }) => phaseState(phase))];
  const tally = (state: SessionState): Tally => ({
    count: states.filter((other) => other === state).length,
    complete,
  });
  const named: RecentSession[] = [
    ...stewards.flatMap(({ name, session }) =>
      session
        ? [{ name, untitledStart: null, meta: [session.harness, session.repo], session }]
        : [],
    ),
    ...others.map((session) => ({
      name: sessionTitle(session),
      untitledStart: untitledStart(session),
      meta: isUntitled(session) ? [] : [session.harness, session.repo],
      session,
    })),
  ];
  return {
    total: { count: states.length, complete },
    working: tally("working"),
    idle: tally("idle"),
    notRunning: tally("notRunning"),
    other: tally("other"),
    recent: named
      .toSorted((a, b) =>
        newestFirst(Date.parse(a.session.observedAt), Date.parse(b.session.observedAt)),
      )
      .slice(0, 3),
  };
}

export interface ClockFailure {
  job: string;
  at: number;
  message: string;
}

export interface ClockSummary {
  healthy: boolean | null;
  lastTick: number | null;
  failure: ClockFailure | null;
  held: boolean;
}

export function clockSummary(clock: ClockResponse | null): ClockSummary {
  const jobs = clock?.health.ok ? clock.health.data.jobs : [];
  const runs = jobs.flatMap(({ lastRunAt }) => (lastRunAt === null ? [] : [lastRunAt]));
  const failures = jobs.flatMap(({ name, lastError, failedRuns }): ClockFailure[] => [
    ...(lastError ? [{ job: name, ...lastError }] : []),
    ...(failedRuns ?? []).map(({ startedAt, exit }) => ({
      job: name,
      at: startedAt,
      message: `Exit ${exit}`,
    })),
  ]);
  const decision = clock?.pause.ok ? clock.pause.data.decision : null;
  return {
    healthy: jobs.length > 0 ? jobs.every((job) => job.healthy) : null,
    lastTick: runs.length > 0 ? Math.max(...runs) : null,
    failure: failures.toSorted((a, b) => newestFirst(a.at, b.at))[0] ?? null,
    held: decision === "paused" || decision === "unavailable",
  };
}

export type WaitingItem =
  | { kind: "pull"; at: number | null; row: Row }
  | { kind: "task"; at: number | null; item: TodoTask };

export function oldestWaiting({ pulls, tasks }: Todo, limit = 5): WaitingItem[] {
  const items: WaitingItem[] = [
    ...pulls.rows.map((row) => ({ kind: "pull" as const, at: row.pull.updatedAt, row })),
    ...tasks.open.map((item) => ({ kind: "task" as const, at: item.task.updatedAt, item })),
  ];
  return items
    .toSorted((a, b) => (a.at ?? Number.MAX_VALUE) - (b.at ?? Number.MAX_VALUE))
    .slice(0, limit);
}

export type HomeCard = "waiting" | "fleet" | "limits" | "pulls" | "clock";

export interface HomeLayout {
  left: readonly HomeCard[];
  right: readonly HomeCard[];
}

export const HOME_LAYOUTS = [
  { left: ["waiting", "pulls", "clock"], right: ["fleet", "limits"] },
  { left: ["waiting", "clock"], right: ["fleet", "limits", "pulls"] },
  { left: ["waiting", "limits"], right: ["fleet", "pulls", "clock"] },
] as const satisfies readonly HomeLayout[];

// Picks the layout whose columns end closest together, from the usual height of each card in pixels.
export function homeLayout(rows: {
  waiting: number;
  sessions: number;
  limits: number;
}): HomeLayout {
  const heights: Record<HomeCard, number> = {
    waiting: rows.waiting === 0 ? 137 : 100 + 100 * rows.waiting,
    fleet: 186 + 77 * rows.sessions,
    limits: rows.limits === 0 ? 180 : 115 + 93 * rows.limits,
    pulls: 190,
    clock: 237,
  };
  const height = (cards: readonly HomeCard[]) =>
    cards.reduce((sum, card) => sum + heights[card] + 20, 0);
  const gap = ({ left, right }: HomeLayout) => Math.abs(height(left) - height(right));
  const [first, ...others] = HOME_LAYOUTS;
  return others.reduce<HomeLayout>((best, next) => (gap(next) < gap(best) ? next : best), first);
}

export const oldestListed = ({ items }: WaitingList, limit = 5): ListedItem[] =>
  items.filter(({ onHold }) => !onHold).slice(0, limit);

function waitingText(todo: Tally): string {
  if (isUnknown(todo)) return "can't tell what waits for you";
  if (todo.count === 0) return "nothing waits for you";
  return todo.count === 1 && todo.complete
    ? "1 thing waits for you"
    : `${tallyText(todo)} things wait for you`;
}

function workingText(working: Tally): string {
  if (isUnknown(working)) return "sessions unknown";
  return `${tallyText(working)} ${working.count === 1 && working.complete ? "session" : "sessions"} working`;
}

function clockText({ healthy, held }: ClockSummary): string {
  const health = healthy === null ? "clock unknown" : healthy ? "clock healthy" : "clock unhealthy";
  return held ? `${health}, starts held` : health;
}

export function homeSummary(todo: Tally, working: Tally, clock: ClockSummary): string {
  const text = [waitingText(todo), workingText(working), clockText(clock)].join(" · ");
  return text.charAt(0).toUpperCase() + text.slice(1);
}
