import { describe, expect, test } from "vitest";
import type { Pull, PullsSnapshot, WorkSnapshot } from "../../src/shared/api";
import { fixtureClient } from "../../src/web/stories/fixtures";
import {
  badgeText,
  botLogin,
  botUpdatesSummary,
  listGroups,
  listSummary,
  listTally,
  partitionBotPulls,
  pullWord,
  selectList,
  selectTodo,
  tallyText,
  taskLink,
  taskWord,
  todoPulls,
  todoSummary,
  todoTasks,
  type WaitingEntry,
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
    [3, true, 5, true, 1, "3 pull requests and 5 tasks wait for you, 1 on hold."],
    [1, true, 0, true, 0, "1 pull request waits for you."],
    [0, true, 1, true, 0, "1 task waits for you."],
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

describe("selectList grouping and counts", () => {
  const entry = (
    overrides: Partial<WaitingEntry> & Pick<WaitingEntry, "kind" | "key">,
  ): WaitingEntry => ({
    title: overrides.key,
    url: null,
    owner: "alpha",
    since: null,
    reason: null,
    needs: null,
    askedBy: null,
    detail: null,
    bot: null,
    ...overrides,
  });

  async function listWith(
    items: WaitingEntry[],
    {
      blockedKeys = [],
      snoozed = null,
      complete = true,
    }: {
      blockedKeys?: string[];
      snoozed?: (WaitingEntry & { until: string })[] | null;
      complete?: boolean;
    } = {},
  ) {
    const work = await workWith({
      owned: blockedKeys.map((key) => ({ key, phase: "blocked" })),
    });
    const list = selectList({
      serverTime: time,
      work: ok({
        ...work,
        waitingForMaintainer: { complete, problems: [], items, snoozed },
      }),
    });
    if (!list) throw new Error("expected waiting list");
    return list;
  }

  test.each([
    ["pull", null, false, "prs", false],
    ["pull", "confirm", false, "prs", false],
    ["task", "confirm", true, "confirm", false],
    ["wait", "confirm", false, "confirm", false],
    ["pull", "decision", false, "prs", false],
    ["pull", "action", false, "prs", false],
    ["pull", "parked", false, "prs", false],
    ["pull", "unknown-mark", false, "prs", false],
    ["task", "decision", false, "decisions", false],
    ["task", "decision", true, "decisions", false],
    ["task", "action", false, "actions", false],
    ["task", "action", true, "actions", false],
    ["task", "parked", false, null, true],
    ["task", "parked", true, null, true],
    ["task", null, false, "actions", false],
    ["task", null, true, null, true],
    ["task", "unknown-mark", false, "actions", false],
    ["task", "unknown-mark", true, "actions", false],
    ["wait", "decision", true, "decisions", false],
    ["wait", "action", true, "actions", false],
    ["wait", "parked", false, null, true],
    ["wait", null, true, "actions", false],
    ["wait", "unknown-mark", true, "actions", false],
    ["example-kind", "decision", false, "decisions", false],
    ["example-kind", "parked", false, null, true],
    ["example-kind", "action", false, "actions", false],
    ["example-kind", null, true, "actions", false],
    ["example-kind", "unknown-mark", false, "actions", false],
  ] as const)(
    "kind=%s needs=%j blocked=%s -> group=%s onHold=%s",
    async (kind, needs, isBlocked, expectedGroup, expectedOnHold) => {
      const list = await listWith([entry({ kind, key: "EX-1", needs })], {
        blockedKeys: isBlocked ? ["EX-1"] : [],
      });
      expect(list.items).toHaveLength(1);
      expect(list.items[0]?.group).toBe(expectedGroup);
      expect(list.items[0]?.onHold).toBe(expectedOnHold);
      expect(list.total.count).toBe(expectedOnHold ? 0 : 1);
      expect(list.onHold).toHaveLength(expectedOnHold ? 1 : 0);
    },
  );

  test("omits Decisions when no item or snoozed entry has a mark", async () => {
    const list = await listWith(
      [
        entry({ kind: "pull", key: "example-org/example-repo#1", needs: null }),
        entry({ kind: "task", key: "EX-1", needs: null }),
        entry({ kind: "task", key: "EX-2", needs: null }),
      ],
      { blockedKeys: ["EX-2"] },
    );
    expect(list.hasMarks).toBe(false);
    expect(listGroups(list).map(({ title, tally }) => [title, tally.count])).toEqual([
      ["PRs", 1],
      ["Actions", 1],
    ]);
    expect(list.total).toEqual({ count: 2, complete: true });
    expect(list.onHold.map(({ item }) => item.key)).toEqual(["EX-2"]);
  });

  test("keeps empty Decisions when marks are present anywhere in the list or snoozed", async () => {
    const fromAction = await listWith([
      entry({ kind: "pull", key: "example-org/example-repo#1", needs: null }),
      entry({ kind: "task", key: "EX-1", needs: "action" }),
    ]);
    expect(fromAction.hasMarks).toBe(true);
    expect(listGroups(fromAction).map(({ title, tally }) => [title, tally.count])).toEqual([
      ["PRs", 1],
      ["Decisions", 0],
      ["Actions", 1],
    ]);

    const fromSnoozed = await listWith(
      [entry({ kind: "pull", key: "example-org/example-repo#1", needs: null })],
      {
        snoozed: [
          {
            ...entry({ kind: "task", key: "EX-9", needs: "decision" }),
            until: "2026-01-02T09:00:00Z",
          },
        ],
      },
    );
    expect(fromSnoozed.hasMarks).toBe(true);
    expect(listGroups(fromSnoozed).map(({ title }) => title)).toEqual([
      "PRs",
      "Decisions",
      "Actions",
    ]);
    expect(listTally(fromSnoozed, "prs")).toEqual({ count: 1, complete: true });
  });

  test("summarises parked-only and incomplete lists accurately", async () => {
    const parkedOnly = await listWith([
      entry({ kind: "task", key: "EX-1", needs: "parked" }),
      entry({ kind: "wait", key: "EX-2", needs: "parked" }),
    ]);
    expect(parkedOnly.total).toEqual({ count: 0, complete: true });
    expect(listSummary(parkedOnly)).toBe("Nothing waits for you, 2 on hold.");

    const incompleteParkedOnly = await listWith(
      [entry({ kind: "task", key: "EX-1", needs: "parked" })],
      { complete: false },
    );
    expect(listSummary(incompleteParkedOnly)).toBe("1 on hold. Part of the list can't be read.");
  });

  test("partitions bot pull requests only and keeps all counts inclusive", async () => {
    const list = await listWith([
      entry({ kind: "pull", key: "example-org/example-repo#1", bot: null }),
      entry({ kind: "pull", key: "example-org/example-repo#2", bot: "dependabot" }),
      entry({ kind: "pull", key: "example-org/example-repo#3", bot: "renovate[bot]" }),
      entry({ kind: "task", key: "EX-1", bot: "dependabot" }),
      entry({ kind: "pull", key: "example-org/example-repo#4", bot: "   " }),
    ]);
    expect(list.total).toEqual({ count: 5, complete: true });
    expect(listTally(list, "prs")).toEqual({ count: 4, complete: true });
    const prsGroup = listGroups(list).find(({ key }) => key === "prs");
    if (!prsGroup) throw new Error("missing prs group");
    expect(prsGroup.tally).toEqual({ count: 4, complete: true });
    const { regular, bot } = partitionBotPulls(prsGroup.items);
    expect(regular.map(({ item }) => item.key)).toEqual([
      "example-org/example-repo#1",
      "example-org/example-repo#4",
    ]);
    expect(bot.map(({ item }) => item.key)).toEqual([
      "example-org/example-repo#2",
      "example-org/example-repo#3",
    ]);
    expect(botLogin(entry({ kind: "task", key: "EX-1", bot: "dependabot" }))).toBeNull();
    const [firstBot] = bot;
    if (!firstBot) throw new Error("missing bot");
    expect(botUpdatesSummary([firstBot])).toBe("1 Dependabot update");
    expect(botUpdatesSummary([firstBot, firstBot])).toBe("2 Dependabot updates");
    expect(
      botUpdatesSummary([
        firstBot,
        {
          ...firstBot,
          item: { ...firstBot.item, key: "example-org/example-repo#8", bot: "DEPENDABOT" },
        },
      ]),
    ).toBe("2 Dependabot updates");
    expect(botUpdatesSummary(bot)).toBe("2 bot updates (Dependabot, Renovate)");
    expect(
      botUpdatesSummary([
        {
          item: entry({ kind: "pull", key: "example-org/example-repo#9", bot: "custom-updater" }),
          group: "prs",
          onHold: false,
        },
      ]),
    ).toBe("1 Custom-updater update");
  });

  test("uses server group, counts and waitingCount when present, falling back on unknown group", async () => {
    const work = await workWith({ owned: [{ key: "EX-4", phase: "blocked" }] });
    const list = selectList({
      serverTime: time,
      work: ok({
        ...work,
        waitingForMaintainer: {
          complete: true,
          problems: [],
          items: [
            // group disagrees with kind/needs on purpose to prove server group is used
            entry({ kind: "task", key: "EX-1", needs: "action", group: "decision" }),
            entry({ kind: "task", key: "EX-2", needs: "decision", group: "on_hold" }),
            // unknown group must not hide the item: falls back to existing rule (blocked -> onHold)
            entry({ kind: "task", key: "EX-3", needs: "confirm", group: "future_group" }),
            entry({ kind: "task", key: "EX-4", needs: null, group: "future_group" }),
          ],
          snoozed: null,
          counts: { pull: 7, decision: 3, action: 5, confirm: 2, onHold: 9 },
          waitingCount: 17,
        },
      }),
    });
    if (!list) throw new Error("expected waiting list");
    expect(list.items.map(({ item, group, onHold }) => [item.key, group, onHold])).toEqual([
      ["EX-1", "decisions", false],
      ["EX-2", null, true],
      ["EX-3", "confirm", false],
      ["EX-4", null, true],
    ]);
    expect(list.total).toEqual({ count: 17, complete: true });
    expect(listTally(list, "prs")).toEqual({ count: 7, complete: true });
    expect(listTally(list, "decisions")).toEqual({ count: 3, complete: true });
    expect(listTally(list, "actions")).toEqual({ count: 5, complete: true });
    expect(listTally(list, "confirm")).toEqual({ count: 2, complete: true });
    expect(list.onHoldCount).toBe(9);
    expect(listSummary(list)).toBe("17 things wait for you, 9 on hold.");
  });

  test("treats null counts and waitingCount as unknown, never zero", async () => {
    const work = await workWith({});
    const list = selectList({
      serverTime: time,
      work: ok({
        ...work,
        waitingForMaintainer: {
          complete: true,
          problems: [],
          items: [entry({ kind: "pull", key: "example-org/example-repo#1", group: "pull" })],
          snoozed: null,
          counts: { pull: null, decision: null, action: null, confirm: null, onHold: null },
          waitingCount: null,
        },
      }),
    });
    if (!list) throw new Error("expected waiting list");
    expect(list.total).toEqual({ count: 0, complete: false });
    expect(tallyText(list.total)).toBe("—");
    expect(listTally(list, "prs")).toEqual({ count: 0, complete: false });
    expect(tallyText(listTally(list, "prs"))).toBe("—");
    expect(list.onHoldCount).toBeNull();
    expect(listSummary(list)).toBe("Part of the list can't be read.");
  });
});
