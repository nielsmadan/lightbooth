import { describe, expect, test } from "vitest";
import type {
  ClockJob,
  ClockResponse,
  FleetResponse,
  Pull,
  PullsResponse,
  SessionView,
  StewardView,
  WorkResponse,
  WorkSnapshot,
} from "../../src/shared/api";
import {
  blockedTasks,
  clockSummary,
  HOME_LAYOUTS,
  homeLayout,
  homeSummary,
  oldestWaiting,
  pullCounts,
  sessionCounts,
} from "../../src/web/homeData";
import { selectTodo } from "../../src/web/todo";

const time = "2026-01-01T12:00:00Z";
const now = Date.parse(time);
const epoch = now / 1000;

const ok = <T>(data: T) => ({
  ok: true as const,
  data,
  fetchedAt: time,
  warnings: [] as string[],
  stale: null,
});
const failed = {
  ok: false as const,
  error: { source: "slimemold" as const, command: "example-read", message: "Example failure" },
  fetchedAt: time,
  warnings: [] as string[],
};

type Task = WorkSnapshot["unowned"]["tasks"][number];
const task = (key: string, overrides: Partial<Task> = {}): Task => ({
  key,
  title: `Example task ${key}`,
  state: "ready",
  phase: "ready",
  holdReason: null,
  link: null,
  updatedAt: epoch,
  forMaintainer: true,
  stale: false,
  ...overrides,
});
const counts = (blocked: number | null) => ({
  inProgress: 0,
  blocked,
  forMaintainer: 0,
  pulls: 0,
  workers: 0,
  stale: 0,
});
const work = (
  blocked: { owners: (number | null)[]; unowned: number | null },
  { status = "ok", tasks = [] as Task[] } = {},
): WorkResponse["work"] =>
  ok({
    generatedAt: epoch,
    staleAfterDays: 5,
    waitingForMaintainer: null,
    sources: { tasks: { status, readAt: epoch } },
    owners: blocked.owners.map((value, index) => ({
      name: `example-${index}`,
      group: null,
      kind: "managed",
      session: null,
      counts: counts(value),
      tasks: [],
      pulls: [],
      workers: [],
    })),
    unowned: { count: tasks.length, counts: counts(blocked.unowned), tasks },
  });

const pull = (number: number, overrides: Partial<Pull> = {}): Pull => ({
  number,
  url: `https://github.com/example-org/example-repo/pull/${number}`,
  title: `Example pull request ${number}`,
  state: "open",
  agent: "example-agent",
  head: "example-branch",
  checks: "passing",
  conflict: false,
  createdAt: epoch,
  updatedAt: epoch,
  closedAt: null,
  closedBy: null,
  closingComment: null,
  mergedAt: null,
  mergedBy: null,
  answers: { maintainer: null, lookCloser: null },
  maintainerText: null,
  lookCloserText: null,
  waitingFor: { kind: "reviewer", who: "example-agent" },
  ...overrides,
});
const forMaintainer = { waitingFor: { kind: "maintainer", who: "alpha" } };
const pulls = (list: Pull[], readAt: number | null = epoch): PullsResponse["pulls"] =>
  ok({
    generatedAt: epoch,
    maintainer: "alpha",
    repos: [{ repo: "example-org/example-repo", readAt, complete: readAt !== null, pulls: list }],
  });

const session = (id: string, phase: string, secondsAgo = 0): SessionView => ({
  id,
  harness: "codex",
  title: `Example ${id}`,
  phase,
  lastEvent: null,
  observedAt: new Date(now - secondsAgo * 1000).toISOString(),
  startedAt: null,
  model: null,
  effort: null,
  turns: null,
  subagents: null,
  repo: null,
  branch: null,
});
const steward = (
  name: string,
  bindingState: string | null,
  live: SessionView | null = null,
): StewardView => ({
  name,
  harness: "codex",
  configured: true,
  bindingState,
  cause: null,
  detail: null,
  sessionId: live?.id ?? null,
  session: live,
  reachable: null,
  pending: null,
});
const fleet = (
  stewards: FleetResponse["stewards"],
  otherSessions: FleetResponse["otherSessions"],
): FleetResponse => ({ serverTime: time, stewards, otherSessions, health: ok([]) });

const job = (overrides: Partial<ClockJob> = {}): ClockJob => ({
  name: "example-job",
  expectedIntervalSecs: 300,
  lastRunAt: epoch - 60,
  lastSuccessAt: epoch - 60,
  lastError: null,
  launchdLastExit: 0,
  failedRuns: [],
  missedSlots: [],
  unobservedSlots: [],
  healthy: true,
  reason: null,
  ...overrides,
});
const clock = (jobs: ClockJob[], decision = "allowed"): ClockResponse => ({
  serverTime: time,
  health: ok({ version: "example", commit: null, generatedAt: epoch, jobs }),
  selfcheck: failed,
  pause: ok({ decision, reason: null }),
  log: failed,
});

const todo = (pullsPart: PullsResponse["pulls"], workPart: WorkResponse["work"]) =>
  selectTodo({ serverTime: time, pulls: pullsPart }, { serverTime: time, work: workPart });

describe("blockedTasks", () => {
  test("adds owners and unassigned tasks", () => {
    expect(blockedTasks(work({ owners: [2, 0], unowned: 3 }))).toEqual({
      count: 5,
      complete: true,
    });
  });
  test("keeps the known part when one count is unknown", () => {
    expect(blockedTasks(work({ owners: [2, null], unowned: 3 }))).toEqual({
      count: 5,
      complete: false,
    });
  });
  test.each([
    ["no answer yet", null],
    ["a failed source", failed],
    ["tasks not configured", work({ owners: [null], unowned: null }, { status: "unconfigured" })],
  ])("is unknown with %s", (_, part) => {
    expect(blockedTasks(part)).toEqual({ count: 0, complete: false });
  });
});

describe("pullCounts", () => {
  test("splits active pull requests and counts merges from the last 24 hours", () => {
    const merged = (number: number, hoursAgo: number) =>
      pull(number, { state: "merged", mergedAt: epoch - hoursAgo * 3600 });
    const part = pulls([
      pull(1, forMaintainer),
      pull(2),
      pull(3, { state: "draft" }),
      merged(4, 23),
      merged(5, 25),
      pull(6, { state: "closed", closedAt: epoch }),
    ]);
    expect(pullCounts(part, now)).toEqual({
      open: { count: 3, complete: true },
      others: { count: 2, complete: true },
      merged: { count: 1, complete: true },
    });
  });
  test("marks counts incomplete when a repository is unread", () => {
    expect(pullCounts(pulls([pull(1)], null), now).open).toEqual({ count: 1, complete: false });
  });
  test("is unknown when the source fails", () => {
    expect(pullCounts(failed, now).merged).toEqual({ count: 0, complete: false });
  });
});

describe("sessionCounts", () => {
  test("groups stewards and other sessions by state", () => {
    const result = sessionCounts(
      fleet(
        ok([
          steward("alpha", "live", session("a", "working")),
          steward("example-failed", "failed"),
          steward("example-unbound", null),
          steward("example-lost", "live"),
        ]),
        ok([session("b", "idle"), session("c", "permission")]),
      ),
    );
    expect(result).toMatchObject({
      total: { count: 6, complete: true },
      working: { count: 1 },
      idle: { count: 1 },
      notRunning: { count: 2 },
      other: { count: 2 },
    });
  });
  test("names the three most recently active sessions, newest first", () => {
    const { recent } = sessionCounts(
      fleet(
        ok([steward("alpha", "live", session("a", "idle", 30))]),
        ok([
          session("b", "working", 90),
          { ...session("c", "working", 10), title: null },
          session("d", "idle", 60),
        ]),
      ),
    );
    expect(recent.map(({ name, meta }) => [name, meta])).toEqual([
      ["codex session", []],
      ["alpha", ["codex", null]],
      ["Example d", ["codex", null]],
    ]);
  });
  test.each([
    ["stewards", 0],
    ["other sessions", 1],
  ])("is incomplete when records of the %s were skipped", (_, index) => {
    const parts = [ok([steward("alpha", null)]), ok([session("b", "working")])] as const;
    parts[index]?.warnings.push("1 example records skipped");
    const result = sessionCounts(fleet(...parts));
    expect(result.working).toEqual({ count: 1, complete: false });
    expect(result.idle).toEqual({ count: 0, complete: false });
  });
  test("is incomplete when one of the two lists fails", () => {
    const result = sessionCounts(fleet(failed, ok([session("b", "working")])));
    expect(result.working).toEqual({ count: 1, complete: false });
    expect(result.notRunning).toEqual({ count: 0, complete: false });
  });
});

describe("clockSummary", () => {
  test("uses the newest run and the newest failure across jobs", () => {
    const summary = clockSummary(
      clock([
        job({ lastRunAt: epoch - 200, lastError: { at: epoch - 900, message: "Example error" } }),
        job({ name: "example-other", failedRuns: [{ startedAt: epoch - 500, exit: 2 }] }),
      ]),
    );
    expect(summary).toEqual({
      healthy: true,
      lastTick: epoch - 60,
      failure: { job: "example-other", at: epoch - 500, message: "Exit 2" },
      held: false,
    });
  });
  test("is unhealthy when any job is", () => {
    expect(clockSummary(clock([job(), job({ healthy: false })])).healthy).toBe(false);
  });
  test.each(["paused", "unavailable"])(
    "reports held starts when the decision is %s",
    (decision) => {
      expect(clockSummary(clock([job()], decision)).held).toBe(true);
    },
  );
  test.each([
    ["no answer yet", null],
    ["no jobs", clock([])],
    ["a failed source", { ...clock([]), health: failed }],
  ])("has unknown health with %s", (_, response) => {
    expect(clockSummary(response)).toMatchObject({ healthy: null, lastTick: null, failure: null });
  });
});

describe("homeLayout", () => {
  test.each([
    [{ waiting: 5, sessions: 2, limits: 3 }, ["fleet", "limits", "pulls"]],
    [{ waiting: 5, sessions: 3, limits: 4 }, ["fleet", "limits"]],
    [{ waiting: 1, sessions: 3, limits: 5 }, ["fleet", "pulls", "clock"]],
    [{ waiting: 0, sessions: 1, limits: 3 }, ["fleet", "limits"]],
  ])("with %j the right column holds %j", (rows, right) => {
    expect(homeLayout(rows).right).toEqual(right);
  });

  test("every layout shows each card once", () => {
    for (const { left, right } of HOME_LAYOUTS)
      expect([...left, ...right].toSorted()).toEqual([
        "clock",
        "fleet",
        "limits",
        "pulls",
        "waiting",
      ]);
  });
});

describe("oldestWaiting", () => {
  test("mixes pull requests and open tasks, oldest first, unknown ages last", () => {
    const items = oldestWaiting(
      todo(
        pulls([
          pull(1, { ...forMaintainer, updatedAt: epoch - 50 }),
          pull(2, { ...forMaintainer, updatedAt: epoch - 10 }),
        ]),
        work(
          { owners: [], unowned: 1 },
          {
            tasks: [
              task("EX-1", { updatedAt: null }),
              task("EX-2", { updatedAt: epoch - 30 }),
              task("EX-3", { updatedAt: epoch - 90, phase: "blocked" }),
            ],
          },
        ),
      ),
    );
    expect(
      items.map((item) => (item.kind === "pull" ? item.row.pull.number : item.item.task.key)),
    ).toEqual([1, "EX-2", 2, "EX-1"]);
  });
  test("keeps the oldest five", () => {
    const list = Array.from({ length: 7 }, (_, i) =>
      pull(i, { ...forMaintainer, updatedAt: epoch - i }),
    );
    const items = oldestWaiting(todo(pulls(list), work({ owners: [], unowned: 0 })));
    expect(items.map(({ at }) => at)).toEqual([6, 5, 4, 3, 2].map((i) => epoch - i));
  });
});

describe("homeSummary", () => {
  const healthy = clockSummary(clock([job()]));
  const known = (count: number) => ({ count, complete: true });
  const unknown = { count: 0, complete: false };
  test.each([
    [known(4), known(12), healthy, "4 things wait for you · 12 sessions working · clock healthy"],
    [known(1), known(1), healthy, "1 thing waits for you · 1 session working · clock healthy"],
    [known(0), known(0), healthy, "Nothing waits for you · 0 sessions working · clock healthy"],
    [
      { count: 3, complete: false },
      { count: 1, complete: false },
      { ...healthy, healthy: false },
      "3+ things wait for you · 1+ sessions working · clock unhealthy",
    ],
    [
      unknown,
      unknown,
      clockSummary(null),
      "Can't tell what waits for you · sessions unknown · clock unknown",
    ],
    [
      known(2),
      known(3),
      { ...healthy, held: true },
      "2 things wait for you · 3 sessions working · clock healthy, starts held",
    ],
  ])("reads %#", (todo, working, clockState, expected) => {
    expect(homeSummary(todo, working, clockState)).toBe(expected);
  });
});
