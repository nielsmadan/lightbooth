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
export type ListedItem = { item: WaitingEntry; onHold: boolean };
export type SnoozedEntry = NonNullable<
  NonNullable<WorkSnapshot["waitingForMaintainer"]>["snoozed"]
>[number];
export type WaitingList = {
  items: ListedItem[];
  snoozed: SnoozedEntry[] | null;
  problems: string[];
  total: Tally;
};
export type ListGroup = { title: string; items: ListedItem[]; tally: Tally };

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
  const items = list.items.map((item) => ({
    item,
    onHold: item.kind === "task" && blocked(item.key),
  }));
  return {
    items,
    snoozed: list.snoozed,
    problems: list.problems,
    total: { count: items.length, complete: list.complete },
  };
}

const KINDS = [
  ["pull", "Pull requests"],
  ["task", "Tasks"],
  ["wait", "Blocked on you"],
] as const;

export function listGroups({ items, total }: WaitingList): ListGroup[] {
  const group = (title: string, found: ListedItem[]) => ({
    title,
    items: found,
    tally: { count: found.length, complete: total.complete },
  });
  const known = new Set<string>(KINDS.map(([kind]) => kind));
  const other = items.filter(({ item }) => !known.has(item.kind));
  return [
    ...KINDS.map(([kind, title]) =>
      group(
        title,
        items.filter(({ item }) => item.kind === kind),
      ),
    ),
    ...(other.length > 0 ? [group("Other", other)] : []),
  ];
}

export const listTally = ({ items, total }: WaitingList, kind: string): Tally => ({
  count: items.filter(({ item }) => item.kind === kind).length,
  complete: total.complete,
});

export function listSummary({ items, total }: WaitingList): string {
  const { count, complete } = total;
  const missing = "Part of the list can't be read.";
  if (count === 0) return complete ? "Nothing waits for you." : missing;
  const held = items.filter(({ onHold }) => onHold).length;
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

const amount = (count: number, singular: string, plural: string) =>
  `${count} ${count === 1 ? singular : plural}`;

export function todoSummary({ pulls, tasks, total }: Todo, loading = false): string {
  const { count, complete } = total;
  const missing = loading ? "Still loading the rest." : "Some sources can't be read.";
  if (count === 0)
    return complete ? "Nothing waits for you." : loading ? "Loading what waits for you…" : missing;
  const parts = [
    ...(pulls.count > 0 ? [amount(pulls.count, "pull request", "pull requests")] : []),
    ...(tasks.count > 0 ? [amount(tasks.count, "decision", "decisions")] : []),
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
