import { describe, expect, test } from "vitest";
import type { Pull, PullsSnapshot, WorkSnapshot } from "../../src/shared/api";
import { fixtureClient } from "../../src/web/stories/fixtures";
import {
  badgeText,
  pullWord,
  selectTodo,
  tallyText,
  taskLink,
  taskWord,
  todoPulls,
  todoSummary,
  todoTasks,
  type WorkTask,
} from "../../src/web/todo";

const signal = new AbortController().signal;
const time = "2026-01-01T12:00:00Z";
const ok = <T>(data: T, warnings: string[] = []) => ({
  ok: true as const,
  data,
  fetchedAt: time,
  warnings,
  stale: null,
});

async function pullsData(): Promise<PullsSnapshot> {
  const { pulls } = await fixtureClient("populated").pulls(signal);
  if (!pulls.ok) throw new Error("missing fixture");
  return pulls.data;
}

async function workData(state: "populated" | "unconfigured" | "partial" = "populated") {
  const { work } = await fixtureClient(state).work(signal);
  if (!work.ok) throw new Error("missing fixture");
  return work.data;
}

async function snapshotWith(changes: Partial<Pull>[]): Promise<PullsSnapshot> {
  const data = await pullsData();
  const base = data.repos[0];
  const pull = base?.pulls[0];
  if (!base || !pull) throw new Error("missing pull");
  return {
    ...data,
    repos: [
      { ...base, pulls: changes.map((change, i) => ({ ...pull, number: i + 1, ...change })) },
    ],
  };
}

async function workWith({
  owned = [],
  loose = [],
  looseWaiting = loose.filter((task) => task.forMaintainer).length,
}: {
  owned?: Partial<WorkTask>[];
  loose?: Partial<WorkTask>[];
  looseWaiting?: number;
}): Promise<WorkSnapshot> {
  const data = await workData();
  const owner = data.owners[0];
  const task = owner?.tasks[0];
  if (!owner || !task) throw new Error("missing task");
  const fill = (changes: Partial<WorkTask>[]) => changes.map((change) => ({ ...task, ...change }));
  return {
    ...data,
    owners: [{ ...owner, name: "example-lead", tasks: fill(owned) }],
    unowned: {
      ...data.unowned,
      counts: { ...data.unowned.counts, forMaintainer: looseWaiting },
      tasks: fill(loose),
    },
  };
}

describe("todoPulls", () => {
  test("takes open and draft pulls for the maintainer, oldest first", async () => {
    const snapshot = await snapshotWith([
      { updatedAt: 300, waitingFor: { kind: "maintainer", who: null } },
      { updatedAt: 100, waitingFor: { kind: "merge", who: "alpha" } },
      { updatedAt: 200, state: "draft" },
      { updatedAt: 50, waitingFor: { kind: "merge", who: "example-agent" } },
      { updatedAt: 40, waitingFor: { kind: "merge", who: null } },
      { updatedAt: 30, waitingFor: { kind: "author", who: "alpha" } },
      { updatedAt: 20, state: "merged" },
    ]);
    const found = todoPulls(ok(snapshot));
    expect(found.rows.map(({ pull }) => [pull.number, pullWord(pull)])).toEqual([
      [2, "Ready to merge"],
      [3, "Your review"],
      [1, "Your review"],
    ]);
    expect(found).toMatchObject({ count: 3, complete: true });
  });

  test("an unread repository makes the count incomplete", async () => {
    const snapshot = await pullsData();
    const repos = snapshot.repos.map((repo) => ({ ...repo, complete: false }));
    expect(todoPulls(ok({ ...snapshot, repos })).complete).toBe(false);
    expect(todoPulls(ok(snapshot, ["Example partial data"])).complete).toBe(false);
  });

  test("an unreadable or unloaded source is unknown", async () => {
    const { pulls } = await fixtureClient("error").pulls(signal);
    for (const part of [pulls, null])
      expect(todoPulls(part)).toEqual({ rows: [], count: 0, complete: false });
  });
});

describe("todoTasks", () => {
  test("collects maintainer tasks from owners and unowned and splits blocked ones off", async () => {
    const work = await workWith({
      owned: [
        { key: "A", phase: "in_progress", updatedAt: 300 },
        { key: "B", phase: "blocked", updatedAt: 100 },
        { key: "C", phase: "in_progress", updatedAt: 10, forMaintainer: false },
      ],
      loose: [
        { key: "D", phase: "other", updatedAt: 200 },
        { key: "E", phase: "other", updatedAt: null },
      ],
    });
    const found = todoTasks(ok(work));
    expect(found.open.map(({ task, owner }) => [task.key, owner])).toEqual([
      ["D", null],
      ["A", "example-lead"],
      ["E", null],
    ]);
    expect(found.onHold.map(({ task }) => task.key)).toEqual(["B"]);
    expect(found).toMatchObject({ listed: 4, count: 4, complete: true });
  });

  test("counts unowned tasks beyond the listed ones", async () => {
    const work = await workWith({ owned: [{}], loose: [{}, {}], looseWaiting: 5 });
    expect(todoTasks(ok(work))).toMatchObject({ listed: 3, count: 6 });
  });

  test("an unconfigured source is a known zero and an unreadable one is unknown", async () => {
    expect(todoTasks(ok(await workData("unconfigured")))).toMatchObject({
      status: "unconfigured",
      count: 0,
      complete: true,
    });
    expect(todoTasks(ok(await workData("partial")))).toMatchObject({
      status: "unreadable",
      count: 0,
      complete: false,
    });
    expect(todoTasks(null)).toMatchObject({ count: 0, complete: false });
  });
});

describe("totals", () => {
  test.each([
    [{ count: 0, complete: true }, "0", null],
    [{ count: 4, complete: true }, "4", "4"],
    [{ count: 3, complete: false }, "3+", "3+"],
    [{ count: 0, complete: false }, "—", null],
  ])("%o reads as %s with badge %s", (tally, text, badge) => {
    expect(tallyText(tally)).toBe(text);
    expect(badgeText(tally)).toBe(badge);
  });

  test("adds pulls and tasks, and is incomplete while one is missing", async () => {
    const client = fixtureClient("populated");
    const [pulls, work] = await Promise.all([client.pulls(signal), client.work(signal)]);
    expect(selectTodo(pulls, work).total).toEqual({ count: 4, complete: true });
    expect(selectTodo(pulls, null).total).toEqual({ count: 2, complete: false });
  });

  test.each([
    [3, true, 5, true, 1, "3 pull requests and 5 decisions wait for you, 1 on hold."],
    [1, true, 0, true, 0, "1 pull request waits for you."],
    [0, true, 1, true, 0, "1 decision waits for you."],
    [0, true, 0, true, 0, "Nothing waits for you."],
    [0, false, 0, true, 0, "Some sources can't be read."],
    [2, true, 0, false, 0, "2 pull requests wait for you. Some sources can't be read."],
  ])(
    "summarises %i (%s) pulls and %i (%s) tasks",
    (pulls, pullsOk, tasks, tasksOk, onHold, text) => {
      const held = { task: {} as WorkTask, owner: null };
      expect(
        todoSummary({
          pulls: { rows: [], count: pulls, complete: pullsOk },
          tasks: {
            status: "ok",
            open: [],
            onHold: Array(onHold).fill(held),
            listed: tasks,
            count: tasks,
            complete: tasksOk,
          },
          total: { count: pulls + tasks, complete: pullsOk && tasksOk },
        }),
      ).toBe(text);
    },
  );
});

test.each([
  ["blocked", "blocked", "Blocked"],
  ["in_progress", "doing", "In progress"],
  ["other", "inbox", "New"],
  ["other", "ready", "Ready"],
  ["other", "parked", "parked"],
  ["other", null, "State unknown"],
])("phase %s and state %s read as %s", (phase, state, word) => {
  expect(taskWord({ phase, state })).toBe(word);
});

test.each([
  [null, null],
  ["https://example.com/a", { kind: "web", value: "https://example.com/a" }],
  ["proposals/example.md", { kind: "path", value: "proposals/example.md" }],
  ["proposals/../secret.md", { kind: "text", value: "proposals/../secret.md" }],
  ["http://example.com", { kind: "text", value: "http://example.com" }],
  ["javascript:alert(1)", { kind: "text", value: "javascript:alert(1)" }],
  ["https://", { kind: "text", value: "https://" }],
])("link %s is %o", (link, expected) => {
  expect(taskLink(link)).toEqual(expected);
});
