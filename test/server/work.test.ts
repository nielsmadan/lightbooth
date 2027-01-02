import { expect, test } from "vitest";
import { parseWork } from "../../src/server/sources/slimemold";

const counts = { in_progress: 0, blocked: 1, for_maintainer: 2, pulls: 1, workers: 1, stale: 0 };
const task = {
  key: "P-12",
  title: "Document retries",
  state: "blocked",
  phase: "blocked",
  hold_reason: "waits for P-9",
  updated_at: 1766300000,
  for_maintainer: false,
  stale: false,
};
const input = () => ({
  schema_version: 1,
  generated_at: 1766400000,
  stale_after_days: 5,
  warnings: [],
  sources: {
    tasks: { status: "ok", read_at: 1766400000 },
    pulls: { status: "ok", read_at: 1766399700 },
    workers: { status: "ok", read_at: 1766400000 },
    sessions: { status: "ok", read_at: 1766400000 },
  },
  owners: [
    {
      name: "lead-a",
      group: "leads",
      kind: "managed",
      session: { state: "idle", since: 1766390000, title: "Fix the list" },
      counts,
      tasks: [task],
      pulls: [],
      workers: [
        {
          project: "project",
          task: "add-list",
          profile: "mid",
          state: "running",
          since: 1766395000,
        },
      ],
    },
  ],
  unowned: { count: 1, counts: { ...counts, pulls: null, workers: null }, tasks: [task] },
});
test("parses contract and drops invalid rows with warnings", () => {
  const doc = input();
  doc.owners[0]?.tasks.push({} as typeof task);
  const parsed = parseWork({ ...doc, extra: true });
  expect(parsed.owners[0]?.tasks).toHaveLength(1);
  expect(parsed.owners[0]?.counts.forMaintainer).toBe(2);
  expect(parsed.warnings).toContain("1 slimemold records skipped");
});
test("preserves unknown counts and unavailable source statuses", () => {
  const doc = input();
  doc.sources.tasks = { status: "unconfigured", read_at: null as unknown as number };
  doc.sources.pulls = { status: "unreadable", read_at: null as unknown as number };
  doc.owners[0]!.counts = {
    ...counts,
    in_progress: null as unknown as number,
    for_maintainer: null as unknown as number,
  };
  const parsed = parseWork(doc);
  expect(parsed.sources.tasks?.status).toBe("unconfigured");
  expect(parsed.sources.pulls?.readAt).toBeNull();
  expect(parsed.owners[0]?.counts.forMaintainer).toBeNull();
});

test("parses a contract pull and nullable task state", () => {
  const doc = input();
  const owner = doc.owners[0];
  if (!owner) throw new Error("missing owner");
  owner.tasks[0] = { ...task, state: null as unknown as string };
  owner.pulls.push({
    repo: "owner/project",
    number: 12,
    url: "https://github.com/owner/project/pull/12",
    title: "Add the list",
    state: "open",
    agent: "lead-a",
    head: "example",
    checks: "passing",
    conflict: false,
    created_at: 1766300000,
    updated_at: 1766390000,
    closed_at: null,
    closed_by: null,
    closing_comment: null,
    merged_at: null,
    merged_by: null,
    answers: { maintainer: false, look_closer: true },
    maintainer_text: "No",
    look_closer_text: "Yes",
    waiting_for: { kind: "reviewer", who: "alder" },
    stale: false,
    parked: { reason: "waiting", at: 1766390000, by: "lead-a" },
  } as never);
  const parsed = parseWork(doc);
  expect(parsed.owners[0]?.tasks[0]?.state).toBeNull();
  expect(parsed.owners[0]?.pulls[0]?.parked?.reason).toBe("waiting");
});

test("keeps a task link and reads a missing one as null", () => {
  const doc = input();
  const linked = { ...task, link: "https://example.com/item" };
  const parsed = parseWork({ ...doc, unowned: { ...doc.unowned, tasks: [linked, task] } });
  expect(parsed.unowned.tasks.map(({ link }) => link)).toEqual(["https://example.com/item", null]);
});

const waitingItem = {
  kind: "task",
  key: "P-12",
  title: "Document retries",
  url: null,
  owner: "lead-a",
  since: "2026-01-01T12:00:00Z",
  reason: "waits for you",
  needs: null,
  askedBy: null,
  detail: null,
  bot: null,
};
const waiting = (items: unknown[], rest: object = {}) => ({
  ...input(),
  waiting_for_maintainer: { complete: true, problems: [], items, ...rest },
});

test("reads the waiting list as absent from an older Slime Mold", () => {
  expect(parseWork(input()).waitingForMaintainer).toBeNull();
});

test("keeps the order, unknown kinds and missing values of the waiting list", () => {
  const bare = { kind: "example-kind", key: "P-13", title: "New kind", extra: true };
  const parsed = parseWork(waiting([waitingItem, bare], { problems: null, extra: true }));
  expect(parsed.waitingForMaintainer).toEqual({
    complete: true,
    problems: [],
    items: [
      waitingItem,
      {
        kind: "example-kind",
        key: "P-13",
        title: "New kind",
        url: null,
        owner: null,
        since: null,
        reason: null,
        needs: null,
        askedBy: null,
        detail: null,
        bot: null,
      },
    ],
    snoozed: null,
  });
  expect(parsed.warnings).toEqual([]);
});

test("reads what to try and who asked on active and snoozed items", () => {
  const marked = {
    ...waitingItem,
    needs: "confirm",
    asked_by: "alpha",
    detail: "Try the shortcut.",
  };
  const list = parseWork(
    waiting([marked], { snoozed: [{ ...marked, until: "2026-01-02" }] }),
  ).waitingForMaintainer;
  const expected = {
    ...waitingItem,
    needs: "confirm",
    askedBy: "alpha",
    detail: "Try the shortcut.",
  };
  expect(list?.items).toEqual([expected]);
  expect(list?.snoozed).toEqual([{ ...expected, until: "2026-01-02" }]);
});

test("reads bot on active and snoozed items and normalises missing or null bot to null", () => {
  const { bot: _omitted, ...withoutBot } = waitingItem;
  const parsed = parseWork(
    waiting(
      [
        { ...waitingItem, kind: "pull", key: "owner/repo#1", bot: "dependabot" },
        { ...waitingItem, kind: "pull", key: "owner/repo#2", bot: null },
        { ...withoutBot, kind: "pull", key: "owner/repo#3" },
      ],
      {
        snoozed: [
          { ...snoozedItem, kind: "pull", key: "owner/repo#4", bot: "renovate" },
          { ...withoutBot, kind: "pull", key: "owner/repo#5", until: "2026-01-02T08:00:00Z" },
        ],
      },
    ),
  );
  expect(parsed.waitingForMaintainer?.items.map(({ key, bot }) => [key, bot])).toEqual([
    ["owner/repo#1", "dependabot"],
    ["owner/repo#2", null],
    ["owner/repo#3", null],
  ]);
  expect(parsed.waitingForMaintainer?.snoozed?.map(({ key, bot }) => [key, bot])).toEqual([
    ["owner/repo#4", "renovate"],
    ["owner/repo#5", null],
  ]);
  expect(parsed.warnings).toEqual([]);
});

test("skips a malformed waiting item with a warning and marks the list incomplete", () => {
  const parsed = parseWork(waiting([{ kind: "task" }, waitingItem]));
  expect(parsed.waitingForMaintainer).toMatchObject({ complete: false, items: [waitingItem] });
  expect(parsed.warnings).toEqual(["waiting_for_maintainer: 1 slimemold records skipped"]);
});

test("reads a malformed waiting list as absent with a warning", () => {
  const parsed = parseWork({ ...input(), waiting_for_maintainer: { items: "none" } });
  expect(parsed.waitingForMaintainer).toBeNull();
  expect(parsed.warnings).toEqual(["waiting_for_maintainer unreadable"]);
});

const snoozedItem = {
  ...waitingItem,
  key: "P-14",
  until: "2026-01-02T08:00:00Z",
  snoozed_at: "2026-01-01T12:00:00Z",
};

test("reads the snoozed items beside the waiting ones", () => {
  const { snoozed_at: _snoozedAt, ...rest } = snoozedItem;
  expect(
    parseWork(waiting([waitingItem], { snoozed: [snoozedItem] })).waitingForMaintainer,
  ).toEqual({
    complete: true,
    problems: [],
    items: [waitingItem],
    snoozed: [rest],
  });
});

test("preserves needs on waiting and snoozed items and normalises missing needs to null", () => {
  const { needs: _omitted, ...withoutNeeds } = waitingItem;
  const parsed = parseWork(
    waiting(
      [
        { ...waitingItem, key: "P-1", needs: "decision" },
        { ...waitingItem, key: "P-2", needs: "action" },
        { ...waitingItem, key: "P-3", needs: "parked" },
        { ...waitingItem, key: "P-4", needs: "future-mark" },
        { ...withoutNeeds, key: "P-5" },
      ],
      {
        snoozed: [
          { ...snoozedItem, key: "P-6", needs: "decision" },
          { ...snoozedItem, key: "P-7", needs: "parked" },
        ],
      },
    ),
  );
  expect(parsed.waitingForMaintainer?.items.map(({ key, needs }) => [key, needs])).toEqual([
    ["P-1", "decision"],
    ["P-2", "action"],
    ["P-3", "parked"],
    ["P-4", "future-mark"],
    ["P-5", null],
  ]);
  expect(parsed.waitingForMaintainer?.snoozed?.map(({ key, needs }) => [key, needs])).toEqual([
    ["P-6", "decision"],
    ["P-7", "parked"],
  ]);
  expect(parsed.warnings).toEqual([]);
});

test("an empty snoozed list differs from a missing one", () => {
  const snoozedOf = (rest: object) =>
    parseWork(waiting([], rest)).waitingForMaintainer?.snoozed ?? null;
  expect(snoozedOf({ snoozed: [] })).toEqual([]);
  expect(snoozedOf({})).toBeNull();
});

test.each([
  ["one malformed entry", [{ key: "P-15" }, snoozedItem], 1, ": 1 slimemold records skipped"],
  ["a list that is no list", "none", undefined, " unreadable"],
])("keeps the waiting items with %s", (_name, snoozed, kept, warning) => {
  const parsed = parseWork(waiting([waitingItem], { snoozed }));
  expect(parsed.waitingForMaintainer).toMatchObject({ complete: false, items: [waitingItem] });
  expect(parsed.waitingForMaintainer?.snoozed?.length).toBe(kept);
  expect(parsed.warnings).toEqual([`waiting_for_maintainer.snoozed${warning}`]);
});

test("keeps missing plan fields and projects absent without warnings", () => {
  const parsed = parseWork(input());
  expect(parsed.projects).toBeNull();
  expect(parsed.owners[0]?.tasks[0]?.step).toBeUndefined();
  expect(parsed.owners[0]?.tasks[0]?.project).toBeUndefined();
  expect(parsed.owners[0]?.tasks[0]?.waitsFor).toBeUndefined();
  expect(parsed.warnings).toEqual([]);
});

test("parses task plan fields and top-level projects", () => {
  const doc = input();
  const planned = {
    ...task,
    step: 1,
    project: "alpha",
    waits_for: [{ key: "P-9", title: "Finish parser", state: "doing", extra: true }],
    extra: true,
  };
  const unplanned = { ...task, key: "P-13", step: null, project: null, waits_for: null };
  const owner = doc.owners[0];
  if (!owner) throw new Error("missing owner");
  owner.tasks = [planned, unplanned];
  const parsed = parseWork({
    ...doc,
    projects: [
      { name: "alpha", owner: "example-lead", repos: ["example-org/alpha"], extra: true },
      { name: "beta", owner: "example-lead", repos: null },
    ],
  });
  expect(parsed.owners[0]?.tasks[0]).toMatchObject({
    key: "P-12",
    step: 1,
    project: "alpha",
    waitsFor: [{ key: "P-9", title: "Finish parser", state: "doing" }],
  });
  expect(parsed.owners[0]?.tasks[1]).toMatchObject({
    key: "P-13",
    step: null,
    project: null,
    waitsFor: null,
  });
  expect(parsed.projects).toEqual([
    { name: "alpha", owner: "example-lead", repos: ["example-org/alpha"] },
    { name: "beta", owner: "example-lead", repos: null },
  ]);
  expect(parsed.warnings).toEqual([]);
});

test("skips malformed plan fields and projects with warnings", () => {
  const doc = input();
  const owner = doc.owners[0];
  if (!owner) throw new Error("missing owner");
  owner.tasks = [{ ...task, step: 1.5 } as unknown as typeof task, task];
  const badEntry = parseWork({
    ...doc,
    projects: [{ owner: "example-lead" }, { name: "alpha", owner: "example-lead", repos: [] }],
  });
  expect(badEntry.owners[0]?.tasks).toHaveLength(1);
  expect(badEntry.projects).toEqual([{ name: "alpha", owner: "example-lead", repos: [] }]);
  expect(badEntry.warnings).toEqual([
    "1 slimemold records skipped",
    "projects: 1 slimemold records skipped",
  ]);
  const badList = parseWork({ ...input(), projects: "none" });
  expect(badList.projects).toBeNull();
  expect(badList.warnings).toEqual(["projects unreadable"]);
});

test("keeps missing subscriptions absent without warnings", () => {
  const parsed = parseWork(input());
  expect(parsed.subscriptions).toBeNull();
  expect(parsed.warnings).toEqual([]);
});

test("parses top-level subscriptions with all fields and nullable values", () => {
  const parsed = parseWork({
    ...input(),
    subscriptions: [
      {
        subscription: "anthropic",
        level: "slow",
        known: true,
        used: 25.0,
        room: 3.571428571428573,
        resets_at: 1798876800,
        fetched_at: 1798353036,
        full_until: null,
        pinned_until: null,
        extra: true,
      },
      {
        subscription: "openai",
        level: "stop",
        known: true,
        used: 92,
        room: -4.5,
        resets_at: 1798876800,
        fetched_at: 1798353036,
        full_until: 1798360000,
        pinned_until: 1798370000,
      },
      {
        subscription: "google",
        level: "ok",
        known: false,
        used: null,
        room: null,
        resets_at: null,
        fetched_at: null,
        full_until: null,
        pinned_until: null,
      },
    ],
  });
  expect(parsed.subscriptions).toEqual([
    {
      subscription: "anthropic",
      level: "slow",
      known: true,
      used: 25,
      room: 3.571428571428573,
      resetsAt: 1798876800,
      fetchedAt: 1798353036,
      fullUntil: null,
      pinnedUntil: null,
    },
    {
      subscription: "openai",
      level: "stop",
      known: true,
      used: 92,
      room: -4.5,
      resetsAt: 1798876800,
      fetchedAt: 1798353036,
      fullUntil: 1798360000,
      pinnedUntil: 1798370000,
    },
    {
      subscription: "google",
      level: "ok",
      known: false,
      used: null,
      room: null,
      resetsAt: null,
      fetchedAt: null,
      fullUntil: null,
      pinnedUntil: null,
    },
  ]);
  expect(parsed.warnings).toEqual([]);
});

test("skips a malformed subscription record and reports a non-array list with warnings", () => {
  const valid = {
    subscription: "anthropic",
    level: "ok",
    known: true,
    used: 12,
    room: 8.5,
    resets_at: 1798876800,
    fetched_at: 1798353036,
    full_until: null,
    pinned_until: null,
  };
  const badRecord = parseWork({
    ...input(),
    subscriptions: [{ subscription: "broken", level: "ok" }, valid],
  });
  expect(badRecord.subscriptions).toEqual([
    {
      subscription: "anthropic",
      level: "ok",
      known: true,
      used: 12,
      room: 8.5,
      resetsAt: 1798876800,
      fetchedAt: 1798353036,
      fullUntil: null,
      pinnedUntil: null,
    },
  ]);
  expect(badRecord.warnings).toEqual(["subscriptions: 1 slimemold records skipped"]);

  const badList = parseWork({ ...input(), subscriptions: "none" });
  expect(badList.subscriptions).toBeNull();
  expect(badList.warnings).toEqual(["subscriptions unreadable"]);
});

test("parses pull_state on tasks, waiting items and snoozed items, tolerating null, missing and unknown values", () => {
  const doc = input();
  const owner = doc.owners[0];
  if (!owner) throw new Error("missing owner");
  owner.tasks = [
    { ...task, key: "P-1", pull_state: "draft" } as typeof task,
    { ...task, key: "P-2", pull_state: "open" } as typeof task,
    { ...task, key: "P-3", pull_state: "merged" } as typeof task,
    { ...task, key: "P-4", pull_state: "closed" } as typeof task,
  ];
  const unownedTasks = [
    { ...task, key: "U-1", pull_state: null } as typeof task,
    { ...task, key: "U-2" },
    { ...task, key: "U-3", pull_state: "queued" } as typeof task,
  ];
  const parsed = parseWork({
    ...doc,
    unowned: { ...doc.unowned, tasks: unownedTasks },
    waiting_for_maintainer: {
      complete: true,
      problems: [],
      items: [
        { ...waitingItem, key: "W-1", pull_state: "draft" },
        { ...waitingItem, key: "W-2", pull_state: "open" },
        { ...waitingItem, key: "W-3", pull_state: "merged" },
        { ...waitingItem, key: "W-4", pull_state: "closed" },
        { ...waitingItem, key: "W-5", pull_state: null },
        { ...waitingItem, key: "W-6" },
        { ...waitingItem, key: "W-7", pull_state: "queued" },
      ],
      snoozed: [
        { ...waitingItem, key: "S-1", pull_state: "merged", until: "2026-01-02T09:00:00Z" },
        { ...waitingItem, key: "S-2", until: "2026-01-02T09:00:00Z" },
      ],
    },
  });
  expect(parsed.warnings).toEqual([]);
  expect(parsed.owners[0]?.tasks.map((t) => t.pullState)).toEqual([
    "draft",
    "open",
    "merged",
    "closed",
  ]);
  expect(parsed.unowned.tasks.map((t) => t.pullState)).toEqual([null, undefined, "queued"]);
  expect(parsed.waitingForMaintainer?.items.map((item) => item.pullState)).toEqual([
    "draft",
    "open",
    "merged",
    "closed",
    null,
    undefined,
    "queued",
  ]);
  expect(parsed.waitingForMaintainer?.snoozed?.map((item) => item.pullState)).toEqual([
    "merged",
    undefined,
  ]);
});

test("parses pushes on waiting and snoozed items and warns on malformed entries without dropping items", () => {
  const goodPush = {
    repository: "example-org/example-app",
    branch: "fix/example",
    commit: "1234567890abcdef1234567890abcdef12345678",
    command:
      "git -C ~/example/repos/example-app push git@github.com:example-org/example-app.git 1234567890abcdef1234567890abcdef12345678:refs/heads/fix/example",
    subjects: ["chore: update workflow"],
    files: [
      { path: ".github/workflows/ci.yml", added: 12, removed: 3 },
      { path: "assets/logo.png", added: null, removed: null },
    ],
    cut: true,
  };
  const unreadablePush = {
    repository: "example-org/example-lib",
    branch: "fix/unreadable",
    commit: "abcdef1234567890abcdef1234567890abcdef12",
    command:
      "git -C ~/example/repos/example-lib push git@github.com:example-org/example-lib.git abcdef1234567890abcdef1234567890abcdef12:refs/heads/fix/unreadable",
    subjects: null,
    files: null,
  };
  const parsed = parseWork(
    waiting(
      [
        { ...waitingItem, key: "W-1", pushes: [goodPush, { bad: true }, unreadablePush] },
        { ...waitingItem, key: "W-2", pushes: "not-an-array" },
        { ...waitingItem, key: "W-3" },
      ],
      {
        snoozed: [
          {
            ...waitingItem,
            key: "S-1",
            until: "2026-01-02T09:00:00Z",
            pushes: [unreadablePush],
          },
        ],
      },
    ),
  );
  expect(parsed.waitingForMaintainer?.complete).toBe(true);
  expect(parsed.waitingForMaintainer?.items.map((item) => item.key)).toEqual(["W-1", "W-2", "W-3"]);
  expect(parsed.waitingForMaintainer?.items[0]?.pushes).toEqual([goodPush, unreadablePush]);
  expect(parsed.waitingForMaintainer?.items[1]?.pushes).toBeUndefined();
  expect(parsed.waitingForMaintainer?.items[2]?.pushes).toBeUndefined();
  expect(parsed.waitingForMaintainer?.snoozed?.[0]?.pushes).toEqual([unreadablePush]);
  expect(parsed.warnings).toEqual([
    "waiting_for_maintainer: W-1 pushes: 1 slimemold records skipped",
    "waiting_for_maintainer: W-2 pushes unreadable",
  ]);
});

test("parses waiting group, counts and waiting_count when present, null or missing", () => {
  const counts = { pull: 2, decision: 1, action: 0, confirm: 1, on_hold: 3 };
  const parsed = parseWork(
    waiting(
      [
        { ...waitingItem, key: "W-1", group: "decision" },
        { ...waitingItem, key: "W-2", group: "future_group" },
        { ...waitingItem, key: "W-3", group: null },
        { ...waitingItem, key: "W-4" },
      ],
      { counts, waiting_count: 4 },
    ),
  );
  expect(parsed.waitingForMaintainer?.items.map((item) => item.group)).toEqual([
    "decision",
    "future_group",
    null,
    undefined,
  ]);
  expect(parsed.waitingForMaintainer?.counts).toEqual({
    pull: 2,
    decision: 1,
    action: 0,
    confirm: 1,
    onHold: 3,
  });
  expect(parsed.waitingForMaintainer?.waitingCount).toBe(4);
  expect(parsed.warnings).toEqual([]);

  const nulls = parseWork(waiting([waitingItem], { counts: null, waiting_count: null }));
  expect(nulls.waitingForMaintainer?.counts).toBeNull();
  expect(nulls.waitingForMaintainer?.waitingCount).toBeNull();
  expect(nulls.warnings).toEqual([]);

  const omitted = parseWork(waiting([waitingItem]));
  expect("counts" in (omitted.waitingForMaintainer ?? {})).toBe(false);
  expect("waitingCount" in (omitted.waitingForMaintainer ?? {})).toBe(false);
  expect(omitted.warnings).toEqual([]);

  const malformed = parseWork(
    waiting([{ ...waitingItem, key: "W-bad", group: 123 }], { counts: "bad", waiting_count: -1 }),
  );
  expect(malformed.waitingForMaintainer?.items).toHaveLength(1);
  expect(malformed.waitingForMaintainer?.items[0]?.group).toBeUndefined();
  expect(malformed.waitingForMaintainer?.counts).toBeUndefined();
  expect(malformed.waitingForMaintainer?.waitingCount).toBeUndefined();
  expect(malformed.warnings).toEqual([
    "waiting_for_maintainer: W-bad group unreadable",
    "waiting_for_maintainer.counts unreadable",
    "waiting_for_maintainer.waiting_count unreadable",
  ]);
});

test("preserves project when optional new fields are malformed", () => {
  const parsed = parseWork({
    ...input(),
    projects: [
      {
        name: "alpha",
        owner: "example-lead",
        repos: [],
        waiting_count: "bad",
        waiting_complete: "yes",
        counts: 42,
      },
    ],
  });
  expect(parsed.projects).toEqual([{ name: "alpha", owner: "example-lead", repos: [] }]);
  expect(parsed.warnings).toEqual([
    "projects: alpha waiting_count unreadable",
    "projects: alpha waiting_complete unreadable",
    "projects: alpha counts unreadable",
  ]);
});

test("parses project waiting_count, waiting_complete and counts when present, null or missing", () => {
  const parsed = parseWork({
    ...input(),
    projects: [
      {
        name: "alpha",
        owner: "example-lead",
        repos: ["example-org/alpha"],
        waiting_count: 5,
        waiting_complete: true,
        counts: {
          in_progress: 2,
          blocked: 1,
          not_started: 3,
          by_state: [
            { state: "ready", count: 2 },
            { state: null, count: 1 },
          ],
        },
      },
      {
        name: "beta",
        owner: "example-lead",
        repos: null,
        waiting_count: null,
        waiting_complete: null,
        counts: {
          in_progress: null,
          blocked: null,
          not_started: null,
          by_state: null,
        },
      },
      {
        name: "gamma",
        owner: null,
        repos: [],
      },
    ],
  });
  expect(parsed.warnings).toEqual([]);
  expect(parsed.projects).toEqual([
    {
      name: "alpha",
      owner: "example-lead",
      repos: ["example-org/alpha"],
      waitingCount: 5,
      waitingComplete: true,
      counts: {
        inProgress: 2,
        blocked: 1,
        notStarted: 3,
        byState: [
          { state: "ready", count: 2 },
          { state: null, count: 1 },
        ],
      },
    },
    {
      name: "beta",
      owner: "example-lead",
      repos: null,
      waitingCount: null,
      waitingComplete: null,
      counts: {
        inProgress: null,
        blocked: null,
        notStarted: null,
        byState: null,
      },
    },
    {
      name: "gamma",
      owner: null,
      repos: [],
    },
  ]);
});
