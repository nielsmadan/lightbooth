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
      },
    ],
    snoozed: null,
  });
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
