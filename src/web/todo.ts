import type { PullsResponse, Sourced, WorkResponse, WorkSnapshot } from "../shared/api";
import { forYou, hasUnreadRepos, isActive, pullRows, type Row } from "./pullRows";

export type WorkTask = WorkSnapshot["unowned"]["tasks"][number];
export type TodoTask = { task: WorkTask; owner: string | null };
export type Tally = { count: number; complete: boolean };

export type TodoPulls = Tally & { rows: Row[] };
export type TodoTasks = Tally & {
  status: string;
  open: TodoTask[];
  onHold: TodoTask[];
  listed: number;
};

const oldestFirst = (a: number | null, b: number | null) =>
  (a ?? Number.MAX_VALUE) - (b ?? Number.MAX_VALUE);

export function todoPulls(part: PullsResponse["pulls"] | null): TodoPulls {
  if (!part?.ok) return { rows: [], count: 0, complete: false };
  const rows = pullRows(part.data)
    .filter((row) => isActive(row) && forYou(row.pull, part.data.maintainer))
    .toSorted((a, b) => oldestFirst(a.pull.updatedAt, b.pull.updatedAt));
  return { rows, count: rows.length, complete: !hasUnreadRepos(part.data, part.warnings) };
}

export function todoTasks(part: Sourced<WorkSnapshot> | null): TodoTasks {
  if (!part?.ok)
    return { status: "unreadable", open: [], onHold: [], listed: 0, count: 0, complete: false };
  const { owners, unowned, sources } = part.data;
  const status = sources.tasks?.status ?? "unreadable";
  const loose = unowned.tasks.filter((task) => task.forMaintainer);
  const tasks = [
    ...owners.flatMap(({ name, tasks }) =>
      tasks.filter((task) => task.forMaintainer).map((task) => ({ task, owner: name })),
    ),
    ...loose.map((task) => ({ task, owner: null })),
  ].toSorted((a, b) => oldestFirst(a.task.updatedAt, b.task.updatedAt));
  const unlisted = Math.max(0, (unowned.counts.forMaintainer ?? 0) - loose.length);
  return {
    status,
    open: tasks.filter(({ task }) => task.phase !== "blocked"),
    onHold: tasks.filter(({ task }) => task.phase === "blocked"),
    listed: tasks.length,
    count: tasks.length + unlisted,
    complete: status === "ok" || status === "unconfigured",
  };
}

const combine = (tallies: Tally[]): Tally => ({
  count: tallies.reduce((sum, { count }) => sum + count, 0),
  complete: tallies.every(({ complete }) => complete),
});

export const tallyText = ({ count, complete }: Tally): string =>
  complete ? `${count}` : count > 0 ? `${count}+` : "—";

export const isUnknown = ({ count, complete }: Tally): boolean => count === 0 && !complete;

export const knownText = (tally: Tally): string | null =>
  isUnknown(tally) ? null : tallyText(tally);

export const badgeText = (tally: Tally): string | null =>
  tally.count > 0 ? tallyText(tally) : null;

export type Todo = { pulls: TodoPulls; tasks: TodoTasks; total: Tally };

export function selectTodo(pulls: PullsResponse | null, work: WorkResponse | null): Todo {
  const found = { pulls: todoPulls(pulls?.pulls ?? null), tasks: todoTasks(work?.work ?? null) };
  return { ...found, total: combine([found.pulls, found.tasks]) };
}

export type WaitingEntry = NonNullable<WorkSnapshot["waitingForMaintainer"]>["items"][number];
export type WaitingGroupKey = "prs" | "decisions" | "actions" | "confirm";
export type ListedItem =
  | { item: WaitingEntry; onHold: true; group: null }
  | { item: WaitingEntry; onHold: false; group: WaitingGroupKey };
export type SnoozedEntry = NonNullable<
  NonNullable<WorkSnapshot["waitingForMaintainer"]>["snoozed"]
>[number];
export type WaitingList = {
  items: ListedItem[];
  onHold: ListedItem[];
  snoozed: SnoozedEntry[] | null;
  problems: string[];
  hasMarks: boolean;
  total: Tally;
};
export type ListGroup = { key: WaitingGroupKey; title: string; items: ListedItem[]; tally: Tally };

function classifyWaiting(item: WaitingEntry, blocked: (key: string) => boolean): ListedItem {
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

export function selectList(work: WorkResponse | null): WaitingList | null {
  const part = work?.work;
  if (!part?.ok) return null;
  const { waitingForMaintainer: list, owners, unowned } = part.data;
  if (!list) return null;
  const tasks = [...owners.flatMap((owner) => owner.tasks), ...unowned.tasks];
  const blocked = (key: string) => {
    const matches = tasks.filter((task) => task.key === key);
    return matches.length > 0 && matches.every(({ phase }) => phase === "blocked");
  };
  const items: ListedItem[] = list.items.map((item) => classifyWaiting(item, blocked));
  const onHold = items.filter((entry) => entry.onHold);
  const hasMarks = [...list.items, ...(list.snoozed ?? [])].some(
    (entry) => (entry.needs ?? null) !== null,
  );
  return {
    items,
    onHold,
    snoozed: list.snoozed,
    problems: list.problems,
    hasMarks,
    total: { count: items.length - onHold.length, complete: list.complete },
  };
}

const GROUPS = [
  ["prs", "PRs"],
  ["decisions", "Decisions"],
  ["actions", "Actions"],
  ["confirm", "To confirm"],
] as const satisfies readonly (readonly [WaitingGroupKey, string])[];

export function listGroups({ items, hasMarks, total }: WaitingList): ListGroup[] {
  return GROUPS.flatMap(([key, title]) => {
    if (key === "decisions" && !hasMarks) return [];
    const found = items.filter((entry) => !entry.onHold && entry.group === key);
    if (key === "confirm" && found.length === 0) return [];
    return [{ key, title, items: found, tally: { count: found.length, complete: total.complete } }];
  });
}

export const listTally = ({ items, total }: WaitingList, group: WaitingGroupKey): Tally => ({
  count: items.filter((entry) => !entry.onHold && entry.group === group).length,
  complete: total.complete,
});

export function botLogin(item: WaitingEntry): string | null {
  if (item.kind !== "pull") return null;
  const login = item.bot?.trim();
  return login ? login : null;
}

export function botDisplayName(login: string): string {
  const base = login.replace(/\[bot\]$/i, "").trim();
  if (!base) return login;
  return base.charAt(0).toUpperCase() + base.slice(1);
}

export function partitionBotPulls(items: readonly ListedItem[]): {
  regular: ListedItem[];
  bot: ListedItem[];
} {
  return {
    regular: items.filter((entry) => botLogin(entry.item) === null),
    bot: items.filter((entry) => botLogin(entry.item) !== null),
  };
}

export function botUpdatesSummary(items: readonly ListedItem[]): string {
  const unique = new Map<string, string>();
  for (const { item } of items) {
    const login = botLogin(item);
    if (!login) continue;
    const name = botDisplayName(login);
    const key = name.toLowerCase();
    if (!unique.has(key)) unique.set(key, name);
  }
  const names = [...unique.values()];
  const count = items.length;
  const noun = count === 1 ? "update" : "updates";
  if (names.length === 1) return `${count} ${names[0]} ${noun}`;
  if (names.length > 1) return `${count} bot ${noun} (${names.join(", ")})`;
  return `${count} bot ${noun}`;
}

export function listSummary({ onHold, total }: WaitingList): string {
  const { count, complete } = total;
  const held = onHold.length;
  const missing = "Part of the list can't be read.";
  if (count === 0) {
    if (!complete) return held > 0 ? `${held} on hold. ${missing}` : missing;
    return held > 0 ? `Nothing waits for you, ${held} on hold.` : "Nothing waits for you.";
  }
  return [
    `${tallyText(total)} ${count === 1 && complete ? "thing waits" : "things wait"} for you`,
    held > 0 ? `, ${held} on hold` : "",
    ".",
    complete ? "" : ` ${missing}`,
  ].join("");
}

const PROPOSAL = /(?<![\w./-])proposals\/[\w./-]*\w/;

export function proposalPath(text: string | null): string | null {
  const found = text?.match(PROPOSAL)?.[0];
  return found && !found.split("/").includes("..") ? found : null;
}

const oneLine = (text: string) => text.replace(/\s+/g, " ").trim();

export function repeatsDetail(reason: string | null, detail: string | null | undefined): boolean {
  if (!reason || !detail) return false;
  const short = oneLine(reason);
  const full = oneLine(detail);
  return short === full || (short.endsWith("…") && full.startsWith(short.slice(0, -1).trimEnd()));
}

const amount = (count: number, singular: string, plural: string) =>
  `${count} ${count === 1 ? singular : plural}`;

export function todoSummary({ pulls, tasks, total }: Todo, loading = false): string {
  const { count, complete } = total;
  const missing = loading ? "Still loading the rest." : "Some sources can't be read.";
  if (count === 0)
    return complete ? "Nothing waits for you." : loading ? "Loading what waits for you…" : missing;
  const parts = [
    ...(pulls.count > 0 ? [amount(pulls.count, "pull request", "pull requests")] : []),
    ...(tasks.count > 0 ? [amount(tasks.count, "task", "tasks")] : []),
  ].join(" and ");
  const held = tasks.onHold.length;
  return [
    `${parts} ${count === 1 ? "waits" : "wait"} for you`,
    held > 0 ? `, ${held} on hold` : "",
    ".",
    complete ? "" : ` ${missing}`,
  ].join("");
}

export const pullWord = ({ waitingFor }: Row["pull"]): string =>
  waitingFor.kind === "merge" ? "Ready to merge" : "Your review";

export function taskWord({ phase, state }: Pick<WorkTask, "phase" | "state">): string {
  if (phase === "blocked") return "Blocked";
  if (phase === "in_progress") return "In progress";
  if (state === "inbox") return "New";
  if (state === "ready") return "Ready";
  return state ?? "State unknown";
}

export type TaskLink = { kind: "web" | "path" | "text"; value: string };

export function taskLink(link: string | null): TaskLink | null {
  if (!link) return null;
  if (link.startsWith("https://") && URL.canParse(link)) return { kind: "web", value: link };
  const inProposals = link.startsWith("proposals/") && !link.split("/").includes("..");
  return { kind: inProposals ? "path" : "text", value: link };
}
