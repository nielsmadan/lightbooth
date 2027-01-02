import type {
  ClockLogEntry,
  ClockResponse,
  ClockTriggersResponse,
  ConfirmationResult,
  FleetResponse,
  LimitsResponse,
  Pull,
  PullsResponse,
  RecentResponse,
  StewardView,
  SubscriptionPace,
  UsageResponse,
  WaitingAnswer,
  WorkSnapshot,
} from "../../shared/api";
import { ApiError, type Client, type WaitingClient } from "../api";
import type { SnoozedEntry, WaitingEntry } from "../todo";
import { type ModelsState, modelsFor } from "./modelsFixtures";
import { type StandardsState, standardsFor } from "./standardsFixtures";
import { type UsageState, usageReportFor } from "./usageFixtures";

export const time = "2026-01-01T12:00:00Z";
const epoch = Date.parse(time) / 1000;
const ok = <T>(data: T) => ({
  ok: true as const,
  data,
  fetchedAt: time,
  warnings: [] as string[],
  stale: null,
});
const error = {
  source: "slimemold" as const,
  command: "example-read",
  message: "Example source unavailable",
};
const failed = { ok: false as const, error, fetchedAt: time, warnings: [] as string[] };
const WAITING_STATES = [
  "todo-list-confirm",
  "todo-list-snooze",
  "todo-list-bots",
  "todo-list-pull-states",
  "todo-list-pushes",
  "todo-list-refused",
  "todo-list-fault",
] as const;
type WaitingState = (typeof WAITING_STATES)[number];

type State =
  | "populated"
  | "plans"
  | "roster"
  | "empty"
  | "loading"
  | "error"
  | "partial"
  | "long"
  | "no-group"
  | "unconfigured"
  | "todo"
  | "todo-empty"
  | "todo-pulls"
  | "todo-tasks"
  | "todo-unread"
  | "todo-list"
  | "todo-list-partial"
  | "todo-list-empty"
  | "todo-list-no-marks"
  | "todo-list-parked"
  | "todo-list-unknown"
  | WaitingState;

const session = {
  id: "example-session",
  harness: "codex",
  title: "Example task",
  phase: "working",
  lastEvent: null,
  observedAt: time,
  startedAt: time,
  model: "example-model",
  effort: "medium",
  turns: 12,
  subagents: 1,
  repo: "example-repo",
  branch: "example-branch",
};
const notRunning = (name: string, detail: string | null): StewardView => ({
  name,
  harness: "claude",
  configured: true,
  bindingState: detail === null ? null : "failed",
  cause: detail === null ? null : "clock",
  detail,
  sessionId: detail === null ? null : `${name}-session`,
  session: null,
  reachable: null,
  pending: null,
});
const absentStewards = [
  notRunning("example-steward", null),
  notRunning("example-lead-a", "process exited"),
  notRunning("example-lead-b", "start failed: example reason"),
  notRunning("example-monitor", null),
  notRunning("example-extra", "thread no longer listed"),
];
const untitledSession = { ...session, id: "example-untitled-session", title: null };

const pull = (number: number, state: string): Pull => ({
  number,
  state,
  title: `Example pull request ${number}`,
  url: `https://github.com/example-org/example-repo/pull/${number}`,
  agent: number === 8 ? null : number === 9 ? "example-agent" : "alpha",
  head: "example-branch",
  checks:
    state === "closed" || state === "merged"
      ? "none"
      : number === 4
        ? "failing"
        : number === 5
          ? "running"
          : "passing",
  conflict: state === "closed" || state === "merged" ? null : number === 6,
  createdAt: epoch - 7200,
  updatedAt: epoch - number,
  closedAt: state === "closed" ? epoch - 60 : null,
  closedBy: state === "closed" ? "example-agent" : null,
  closingComment: state === "closed" ? "Example closing reason" : null,
  mergedAt: state === "merged" ? epoch - number : null,
  mergedBy: state === "merged" ? "example-agent" : null,
  answers: {
    maintainer: number === 1 ? true : number === 2 ? null : false,
    lookCloser: number === 1,
  },
  maintainerText: "Yes — review `example` decision",
  lookCloserText: "Yes — inspect `example` change",
  waitingFor: {
    kind:
      state === "closed" || state === "merged"
        ? "nothing"
        : ([
            "maintainer",
            "merge",
            "reviewer",
            "checks",
            "checks",
            "conflict",
            "author",
            "nobody",
            "merge",
            "example-unknown",
          ][(number - 1) % 10] ?? "reviewer"),
    who:
      state === "closed" || state === "merged" || number === 5 || number === 8
        ? null
        : number === 1 || number === 2
          ? "alpha"
          : "example-agent",
  },
});

const entry: ClockLogEntry = {
  id: "example-entry",
  at: epoch - 60,
  runId: "example-run",
  triggerId: null,
  action: "run-finish",
  target: "alpha",
  outcome: "finished",
  outcomeClass: "ok",
  detail: null,
  job: "example-job",
  exit: 0,
  durationMs: 1200,
  decision: null,
  sessionId: null,
  bellhopMessageId: null,
  message: null,
  cause: null,
};

type Snapshots = { pulls: PullsResponse; work: WorkSnapshot };

function todoSnapshots(state: State, { pulls, work }: Snapshots): Snapshots {
  const owner = work.owners[0];
  const task = owner?.tasks[0];
  if (!pulls.pulls.ok || !owner || !task) throw new Error("missing todo fixture");
  const unread = state === "todo-unread";
  const noPulls = state === "todo-tasks" || state === "todo-empty";
  const withTasks = state === "todo" || state === "todo-tasks";
  const base = { ...task, phase: "other", state: "inbox", holdReason: null };
  const owned = [
    {
      ...base,
      key: "EX-31",
      title: "Example decision with a proposal",
      phase: "in_progress",
      state: "doing",
      holdReason: "Example question: choose option one or option two",
      link: "proposals/example-decision.md",
      updatedAt: epoch - 3 * 86400,
    },
    {
      ...task,
      key: "EX-18",
      title: "Example task on hold",
      holdReason: "Example answer: wait for now, look again later",
      updatedAt: epoch - 9 * 86400,
    },
  ];
  const loose = [
    {
      ...base,
      key: "EX-40",
      title: "Example task with a web link",
      link: "https://example.com/item",
      updatedAt: epoch - 5400,
    },
    { ...base, key: "EX-41", title: "Example ready task", state: "ready", updatedAt: epoch - 900 },
  ];
  const forNobody = (pull: Pull): Pull => ({
    ...pull,
    waitingFor: { kind: "author", who: "example-agent" },
  });
  return {
    pulls: {
      ...pulls,
      pulls: {
        ...pulls.pulls,
        data: {
          ...pulls.pulls.data,
          repos: pulls.pulls.data.repos.map((repo) => ({
            ...repo,
            pulls: noPulls ? repo.pulls.map(forNobody) : repo.pulls,
          })),
        },
      },
    },
    work: {
      ...work,
      sources: {
        ...work.sources,
        tasks: { status: unread ? "unreadable" : "ok", readAt: unread ? null : epoch },
      },
      owners: [{ ...owner, tasks: withTasks ? owned : [] }],
      unowned: {
        count: unread ? null : withTasks ? loose.length : 0,
        counts: {
          ...work.unowned.counts,
          forMaintainer: unread ? null : withTasks ? loose.length : 0,
        },
        tasks: withTasks ? loose : [],
      },
    },
  };
}

function waitingList(state: State): NonNullable<WorkSnapshot["waitingForMaintainer"]> {
  const partial = state === "todo-list-partial";
  const noMarks = state === "todo-list-no-marks";
  const item = (
    kind: string,
    key: string,
    title: string,
    seconds: number | null,
    rest: Partial<WaitingEntry> = {},
  ) => ({
    kind,
    key,
    title,
    url: null,
    owner: null,
    reason: null,
    needs: null,
    askedBy: null,
    detail: null,
    bot: null,
    since: seconds === null ? null : new Date((epoch - seconds) * 1000).toISOString(),
    ...rest,
    ...(noMarks ? { needs: null } : {}),
  });
  const repo = "example-owner/example-repo";
  const pull = (number: number, title: string, seconds: number, rest: Partial<WaitingEntry> = {}) =>
    item("pull", `${repo}#${number}`, title, seconds, {
      url: `https://github.com/${repo}/pull/${number}`,
      reason: "Review requested",
      ...rest,
    });
  const parkedTask = item("task", "EX-18", "Example task on hold", 9 * 86400, {
    owner: "alpha",
    reason: "Example answer: wait for now, look again later",
    needs: "parked",
  });
  const parkedItems = [
    parkedTask,
    item("wait", "EX-19", "Example wait on hold", 4 * 86400, {
      owner: "beta",
      reason: "Example wait: paused until next week",
      needs: "parked",
    }),
  ];
  const items = [
    ...(state === "todo-list-confirm"
      ? [
          item("task", "EX-71", "Try the keyboard shortcut", 3600, {
            needs: "confirm",
            askedBy: "alpha",
            reason: "Open the list.\nPress <Esc> to close it.",
          }),
          item("task", "EX-72", "Check the export", 900, { needs: "confirm" }),
        ]
      : []),
    item("wait", "EX-52", "Example task blocked on an answer", 12 * 86400, {
      owner: "alpha",
      reason: "Example wait: maintainer to answer proposals/example-answer.md",
      needs: "decision",
    }),
    parkedTask,
    pull(7, "Example pull request from another author", 5 * 86400),
    item("task", "EX-31", "Example decision with a proposal", 3 * 86400, {
      url: "proposals/example-decision.md",
      owner: "alpha",
      reason: "Example question: choose option one or option two",
      needs: "decision",
    }),
    pull(1, "Example pull request 1", 86400),
    ...(state === "todo-list-bots"
      ? [
          pull(14, "Bump example-lib from 1.2.0 to 1.3.0", 2 * 86400, { bot: "dependabot" }),
          pull(15, "Bump example-cli from 2.0.1 to 2.1.0", 6 * 3600, { bot: "dependabot" }),
        ]
      : []),
    item("task", "EX-40", "Example task with a web link", 5400, {
      url: "https://example.com/item",
      needs: "action",
    }),
    ...(partial || state === "todo-list-unknown"
      ? [
          item("example-kind", "EX-90", "Example item of a new kind", 900, {
            owner: "alpha",
            reason: "Example note: unknown mark falls into Actions",
            needs: "example-mark",
          }),
        ]
      : []),
    ...(state === "todo-list-pull-states"
      ? [
          item("task", "EX-71", "Example task with a draft pull request", 3600, {
            url: "https://example.com/pull/71",
            owner: "alpha",
            needs: "action",
            pullState: "draft",
          }),
          item("task", "EX-72", "Example task with an open pull request", 7200, {
            url: "https://example.com/pull/72",
            owner: "alpha",
            needs: "action",
            pullState: "open",
          }),
          item("task", "EX-73", "Example task with a merged pull request", 10800, {
            url: "https://example.com/pull/73",
            owner: "alpha",
            needs: "decision",
            pullState: "merged",
          }),
          item("task", "EX-74", "Example task with a closed pull request", 14400, {
            url: "https://example.com/pull/74",
            owner: "alpha",
            needs: "action",
            pullState: "closed",
          }),
        ]
      : []),
    ...(state === "todo-list-pushes"
      ? [
          item("task", "EX-81", "Example task with one branch to push", 3600, {
            owner: "alpha",
            needs: "action",
            pushes: [
              {
                repository: "example-org/example-app",
                branch: "fix/example-workflow",
                commit: "1234567890abcdef1234567890abcdef12345678",
                command:
                  "git -C ~/example/repos/example-app push git@github.com:example-org/example-app.git 1234567890abcdef1234567890abcdef12345678:refs/heads/fix/example-workflow",
                subjects: ["chore: update workflow runner", "fix: pin action version"],
                files: [
                  { path: ".github/workflows/ci.yml", added: 12, removed: 3 },
                  { path: "scripts/check.sh", added: 4, removed: 1 },
                ],
              },
            ],
          }),
          item("task", "EX-82", "Example task with several branches to push", 7200, {
            owner: "beta",
            needs: "action",
            pushes: [
              {
                repository: "example-org/example-app",
                branch: "feat/example-release",
                commit: "abcdef1234567890abcdef1234567890abcdef12",
                command:
                  "git -C ~/example/repos/example-app push git@github.com:example-org/example-app.git abcdef1234567890abcdef1234567890abcdef12:refs/heads/feat/example-release",
                subjects: ["feat: add release workflow"],
                files: [
                  { path: ".github/workflows/release.yml", added: 42, removed: 0 },
                  { path: "assets/badge.png", added: null, removed: null },
                ],
              },
              {
                repository: "example-org/example-lib",
                branch: "chore/example-cut",
                commit: "fedcba0987654321fedcba0987654321fedcba09",
                command:
                  "git -C ~/example/repos/example-lib push git@github.com:example-org/example-lib.git fedcba0987654321fedcba0987654321fedcba09:refs/heads/chore/example-cut",
                subjects: ["chore: first commit", "chore: second commit"],
                files: [{ path: ".github/workflows/test.yml", added: 8, removed: 2 }],
                cut: true,
              },
            ],
          }),
          item("task", "EX-83", "Example task with unreadable push changes", 10800, {
            owner: "gamma",
            needs: "action",
            pushes: [
              {
                repository: "example-org/example-app",
                branch: "fix/example-unreadable",
                commit: "00112233445566778899aabbccddeeff00112233",
                command:
                  "git -C ~/example/repos/example-app push git@github.com:example-org/example-app.git 00112233445566778899aabbccddeeff00112233:refs/heads/fix/example-unreadable",
                subjects: null,
                files: null,
              },
            ],
          }),
        ]
      : []),
    item("task", "EX-41", "Example task with an unknown age", null, { needs: "action" }),
  ];
  return {
    complete: !partial,
    problems: partial ? ["Example search failed: review requests"] : [],
    items: state === "todo-list-empty" ? [] : state === "todo-list-parked" ? parkedItems : items,
    snoozed: isWaitingState(state)
      ? [
          snoozedEntry(pull(3, "Example pull request that can wait", 6 * 86400)),
          snoozedEntry(
            item("task", "EX-60", "Example decision that can wait", 2 * 86400, {
              reason: "Example question: choose a name",
              needs: "decision",
            }),
          ),
        ]
      : null,
  };
}

const olderMessages = Array.from({ length: 14 }, (_, i) => ({
  id: `example-message-${i}`,
  seq: i + 1,
  sender: i % 3 === 0 ? "alpha" : "example-lead-a",
  body: "Example group message with some detail. ".repeat(1 + ((i * 5) % 9)),
  createdAt: new Date((epoch - (14 - i) * 57_000) * 1000).toISOString(),
  parentId: null,
  bodyTruncated: false,
}));

const isWaitingState = (state: State): state is WaitingState =>
  WAITING_STATES.some((waiting) => waiting === state);

const snoozedEntry = (item: WaitingEntry): SnoozedEntry => ({
  ...item,
  until: "2026-01-02T09:00:00Z",
});

function waitingClient(state: State, work: WorkSnapshot): WaitingClient {
  const list = work.waitingForMaintainer;
  const answer = async <T extends WaitingAnswer | ConfirmationResult>(
    change: () => T,
  ): Promise<T | { status: "refused"; reason: string }> => {
    if (state === "todo-list-fault") throw new ApiError(502, "Example snooze file is not writable");
    return state === "todo-list-refused" ? { status: "refused", reason: "unknown-key" } : change();
  };
  return {
    answer: (key, outcome) =>
      answer(() => {
        const item = list?.items.find((entry) => entry.key === key && entry.needs === "confirm");
        if (!list || !item) return { status: "refused", reason: "unknown-key" };
        list.items = list.items.filter((other) => other !== item);
        return {
          status: "answered",
          outcome,
          ...(outcome === "error" ? { notification: "sent" } : {}),
        };
      }),
    snooze: (key) =>
      answer(() => {
        const item = list?.items.find((entry) => entry.key === key);
        if (!list?.snoozed || !item) return { status: "refused", reason: "unknown-key" };
        const entry = snoozedEntry(item);
        list.items = list.items.filter((other) => other !== item);
        list.snoozed = [...list.snoozed, entry];
        return { status: "snoozed", until: entry.until };
      }),
    unsnooze: (key) =>
      answer(() => {
        const entry = list?.snoozed?.find((other) => other.key === key);
        if (!list?.snoozed || !entry) return { status: "not-snoozed" };
        const { until: _until, ...item } = entry;
        list.snoozed = list.snoozed.filter((other) => other !== entry);
        list.items = [...list.items, item];
        return { status: "unsnoozed" };
      }),
    refresh: async () => {
      if (state === "todo-list-fault") throw new ApiError(502, "Example refresh failed");
      if (state === "todo-list-refused") return { status: "refused", reason: "not-configured" };
      return {
        status: "refreshed",
        refreshedAt: time,
        complete: state !== "todo-list-partial",
        problems: state === "todo-list-partial" ? ["Example search failed: review requests"] : [],
      };
    },
  };
}

function listSnapshots(state: State, snapshots: Snapshots): Snapshots {
  const { pulls, work } = todoSnapshots("todo", snapshots);
  const { unowned } = work;
  const [task] = unowned.tasks;
  if (!task) throw new Error("missing list fixture");
  const putOff = { ...task, key: "EX-60", title: "Example decision that can wait", link: null };
  const tasks = isWaitingState(state) ? [...unowned.tasks, putOff] : unowned.tasks;
  return {
    pulls,
    work: {
      ...work,
      unowned: { count: tasks.length, counts: unowned.counts, tasks },
      waitingForMaintainer: waitingList(state),
    },
  };
}

export type LimitsState =
  "ok" | "stale" | "expired" | "unknown" | "no-data" | "source-error" | "off";

export type PaceState = "ok" | "edge" | "absent" | "source-error";

const paceFor = (state: PaceState): SubscriptionPace[] | null => {
  if (state === "absent" || state === "source-error") return null;
  if (state === "edge") {
    return [
      {
        subscription: "anthropic",
        level: "slow",
        known: false,
        used: null,
        room: null,
        resetsAt: null,
        fetchedAt: null,
        fullUntil: null,
        pinnedUntil: epoch + 4 * 3600,
      },
      {
        subscription: "openai",
        level: "slow",
        known: true,
        used: 62,
        room: -4.2,
        resetsAt: epoch + 36 * 3600,
        fetchedAt: epoch - 300,
        fullUntil: epoch + 2 * 3600,
        pinnedUntil: epoch + 6 * 3600,
      },
      {
        subscription: "google",
        level: "burst",
        known: true,
        used: 18,
        room: null,
        resetsAt: epoch + 80 * 3600,
        fetchedAt: epoch - 600,
        fullUntil: null,
        pinnedUntil: null,
      },
    ];
  }
  return [
    {
      subscription: "anthropic",
      level: "ok",
      known: true,
      used: 24,
      room: 14.2,
      resetsAt: epoch + 80 * 3600,
      fetchedAt: epoch - 300,
      fullUntil: null,
      pinnedUntil: null,
    },
    {
      subscription: "openai",
      level: "slow",
      known: true,
      used: 48,
      room: 3.571428571428573,
      resetsAt: epoch + 50 * 3600,
      fetchedAt: epoch - 300,
      fullUntil: null,
      pinnedUntil: null,
    },
    {
      subscription: "google",
      level: "stop",
      known: true,
      used: 92,
      room: -6.4,
      resetsAt: epoch + 18 * 3600,
      fetchedAt: epoch - 300,
      fullUntil: epoch + 2 * 3600,
      pinnedUntil: null,
    },
  ];
};

const limitsFor = (state: LimitsState): LimitsResponse => {
  if (state === "off") return { serverTime: time, off: true };
  if (state === "source-error") {
    const unreadable = {
      source: "ringleader" as const,
      command: "example-read",
      message: "Example source unavailable",
    };
    return { serverTime: time, limits: { ...failed, error: unreadable } };
  }
  const window = (key: string, label: string, usedPercent: number | null, hours: number) => ({
    key,
    label,
    usedPercent: state === "unknown" ? null : usedPercent,
    durationMinutes: null,
    resetsAt: new Date(
      Date.parse(time) + (state === "expired" ? -1 : 1) * hours * 3600000,
    ).toISOString(),
  });
  const account = (label: string, provider: string, windows: ReturnType<typeof window>[]) => ({
    label,
    provider,
    status: windows.length > 0 ? "ok" : "not_configured",
    stale: state === "stale" && windows.length > 0,
    fetchedAt: windows.length > 0 ? new Date(Date.parse(time) - 300000).toISOString() : null,
    windows,
  });
  return {
    serverTime: time,
    limits: ok([
      account(
        "Claude Code",
        "claude",
        state === "no-data"
          ? []
          : [window("five_hour", "5-hour", 42, 3), window("seven_day", "Weekly", 93, 80)],
      ),
      account(
        "Antigravity",
        "antigravity",
        state === "no-data" ? [] : [window("gemini-weekly", "Gemini weekly", 78, 50)],
      ),
      account("Codex", "codex", []),
    ]),
  };
};

export function fixtureClient(
  state: State,
  limits: LimitsState = state === "error" ? "source-error" : "ok",
  usage: UsageState = state === "error" ? "source-error" : state === "empty" ? "missing" : "ok",
  standards: StandardsState = state === "error"
    ? "source-error"
    : state === "empty"
      ? "unconfigured"
      : "populated",
  pace: PaceState = state === "error" ? "source-error" : state === "empty" ? "absent" : "ok",
  models: ModelsState = state === "error"
    ? "source-error"
    : state === "empty"
      ? "no-profiles"
      : "populated",
): Client {
  const empty = state === "empty";
  const fleet: FleetResponse = {
    serverTime: time,
    stewards:
      state === "error"
        ? failed
        : ok(
            empty
              ? []
              : [
                  {
                    name: "alpha",
                    harness: "codex",
                    configured: true,
                    bindingState: "live",
                    cause: "clock",
                    detail: null,
                    sessionId: session.id,
                    session,
                    reachable: true,
                    pending: 2,
                  },
                  ...(state === "roster" ? absentStewards : []),
                ],
          ),
    otherSessions: ok(
      empty
        ? []
        : state === "long"
          ? Array.from({ length: 30 }, (_, i) => ({
              ...session,
              id: `example-session-${i}`,
              title: `Example long task ${i}`,
            }))
          : [
              { ...session, id: "example-other-session", title: "Example other task" },
              ...(state === "roster" ? [untitledSession] : []),
            ],
    ),
    health:
      state === "partial" ? failed : ok([{ name: "example-health", ok: true, detail: "ready" }]),
  };
  const recent: RecentResponse = {
    serverTime: time,
    group:
      state === "no-group"
        ? null
        : {
            ...ok({
              id: "example-group",
              name: "example-group",
              members: ["alpha"],
              messages: empty
                ? []
                : [
                    ...(state === "roster" ? olderMessages : []),
                    {
                      id: "example-message",
                      seq: olderMessages.length + 1,
                      sender: "alpha",
                      body:
                        state === "long"
                          ? "Example message ".repeat(80)
                          : state === "roster"
                            ? "Example group message\\nwith a second line"
                            : "Example group message",
                      createdAt: time,
                      parentId: null,
                      bodyTruncated: state === "long",
                    },
                  ],
            }),
            ...(state === "partial" ? { stale: error, warnings: ["Example partial data"] } : {}),
          },
    clockWakes:
      state === "no-group"
        ? null
        : ok(
            empty
              ? []
              : [
                  {
                    steward: "alpha",
                    messageId: "example-wake",
                    at: time,
                    body:
                      state === "roster"
                        ? "Example wake\\n\\n- first step\\n- second step"
                        : "Example wake",
                  },
                ],
          ),
  };
  const usageAnswer: UsageResponse =
    usage === "off"
      ? { serverTime: time, off: true }
      : {
          serverTime: time,
          report: usage === "source-error" ? failed : ok(usageReportFor(usage)),
        };
  const clock: ClockResponse = {
    serverTime: time,
    health:
      state === "error"
        ? failed
        : ok({
            version: "example",
            commit: null,
            generatedAt: epoch,
            jobs: empty
              ? []
              : [
                  {
                    name: "example-job",
                    expectedIntervalSecs: 60,
                    lastRunAt: epoch - 60,
                    lastSuccessAt: epoch - 60,
                    lastError: null,
                    launchdLastExit: 0,
                    failedRuns: [],
                    missedSlots: [],
                    unobservedSlots: [],
                    healthy: true,
                    reason: null,
                  },
                ],
            leftoverSessions: {
              state: "reported",
              status: state === "partial" ? "partial" : "ok",
              issues: state === "partial" ? ["example_issue"] : [],
              findings: [],
              unreadableFindings: 0,
            },
          }),
    selfcheck:
      state === "partial"
        ? failed
        : ok({
            version: "example",
            commit: null,
            generatedAt: epoch,
            checks: empty ? [] : [{ name: "config_parses", pass: true, message: null }],
          }),
    pause: ok({ decision: "allowed", reason: null }),
    log: ok({
      entries: empty
        ? []
        : [
            {
              ...entry,
              id: "example-start",
              at: epoch - 62,
              action: "run-start",
              outcome: "started",
              exit: null,
              durationMs: null,
            },
            entry,
          ],
      nextBefore: null,
    }),
  };
  const triggers: ClockTriggersResponse = {
    serverTime: time,
    triggers: ok({
      agents: empty
        ? []
        : [
            {
              agent: "alpha",
              phase: "working",
              sessionId: "example-session",
              lastTriggerId: "example-trigger-0",
              lastActionAt: epoch,
            },
          ],
      triggers: empty
        ? []
        : Array.from({ length: state === "long" ? 40 : 1 }, (_, i) => ({
            id: `example-trigger-${i}`,
            at: epoch - i * (state === "long" ? 18_000 : 1),
            kind: "schedule",
            source: "clock",
            target: "alpha",
            actions: [`event:${i + 1}`],
          })),
    }),
  };
  const longTitle = "Example pull request with a very long title ".repeat(6);
  const states = ["open", "draft", "closed", "merged"];
  const pulls: PullsResponse = {
    serverTime: time,
    pulls:
      state === "error"
        ? failed
        : ok({
            generatedAt: epoch,
            maintainer: "alpha",
            repos: [
              {
                repo: "example-owner/example-repo",
                readAt: state === "partial" ? null : epoch,
                complete: state !== "partial",
                pulls: empty
                  ? []
                  : Array.from(
                      { length: state === "long" ? 100 : state === "partial" ? 1 : 12 },
                      (_, i) => ({
                        ...pull(
                          i + 1,
                          state === "long" && i > 9
                            ? "merged"
                            : state === "partial"
                              ? "open"
                              : i < 10
                                ? i === 6
                                  ? "draft"
                                  : "open"
                                : (states[i % 4] ?? "open"),
                        ),
                        ...(state === "long" && i === 0 ? { title: longTitle } : {}),
                      }),
                    ),
              },
            ],
          }),
  };
  const counts = { inProgress: 0, blocked: 1, forMaintainer: 2, pulls: 1, workers: 1, stale: 0 };
  const task = {
    key: "EX-12",
    title: state === "long" ? "Example task with a very long title ".repeat(8) : "Example task",
    state: "blocked",
    phase: "blocked",
    holdReason: "Example reason",
    link: null,
    updatedAt: epoch - 7200,
    forMaintainer: true,
    stale: false,
  };
  const work: WorkSnapshot = {
    waitingForMaintainer: null,
    projects: null,
    subscriptions: paceFor(pace),
    generatedAt: epoch,
    staleAfterDays: 5,
    sources: {
      tasks: {
        status:
          state === "partial" ? "unreadable" : state === "unconfigured" ? "unconfigured" : "ok",
        readAt: state === "partial" || state === "unconfigured" ? null : epoch,
      },
      pulls: {
        status: state === "partial" ? "unreadable" : "ok",
        readAt: state === "partial" ? null : epoch,
      },
      workers: { status: "ok", readAt: epoch },
      sessions: { status: "ok", readAt: epoch },
    },
    owners: [
      {
        name: "alpha",
        group: "stewards",
        kind: "managed",
        session: { state: "working", since: epoch - 600, title: "Example session" },
        counts:
          state === "partial"
            ? {
                ...counts,
                inProgress: null,
                blocked: null,
                forMaintainer: null,
                pulls: null,
                stale: null,
              }
            : state === "unconfigured"
              ? { ...counts, inProgress: null, blocked: null, forMaintainer: 1, stale: null }
              : state === "empty"
                ? {
                    ...counts,
                    inProgress: 0,
                    blocked: 0,
                    forMaintainer: 0,
                    pulls: 0,
                    workers: 0,
                    stale: 0,
                  }
                : counts,
        tasks: state === "empty" || state === "partial" || state === "unconfigured" ? [] : [task],
        pulls:
          state === "empty" || state === "partial"
            ? []
            : [{ ...pull(1, "open"), repo: "example-org/example-repo", stale: true, parked: null }],
        workers:
          state === "empty"
            ? []
            : [
                {
                  project: "example-project",
                  task: "example-task",
                  profile: "mid",
                  state: "running",
                  since: epoch - 300,
                },
              ],
      },
    ],
    unowned: {
      count: state === "unconfigured" || state === "partial" ? null : state === "long" ? 60 : 1,
      counts:
        state === "unconfigured" || state === "partial"
          ? {
              inProgress: null,
              blocked: null,
              forMaintainer: null,
              stale: null,
              pulls: null,
              workers: null,
            }
          : {
              inProgress: 0,
              blocked: state === "long" ? 60 : 1,
              forMaintainer: state === "long" ? 60 : 1,
              stale: 0,
              pulls: null,
              workers: null,
            },
      tasks:
        state === "unconfigured" || state === "partial"
          ? []
          : state === "long"
            ? Array.from({ length: 50 }, (_, i) => ({ ...task, key: `EX-${i}` }))
            : [task],
    },
  };
  if (state === "populated" || state === "roster") {
    const base = work.owners[0];
    if (!base) throw new Error("missing owner fixture");
    const empty = {
      ...base,
      tasks: [],
      pulls: [],
      workers: [],
      counts: { inProgress: 0, blocked: 0, forMaintainer: 0, pulls: 0, workers: 0, stale: 0 },
    };
    work.owners.push(
      { ...empty, name: "example-steward", group: "stewards" },
      { ...empty, name: "example-lead-a", group: "leads" },
      {
        ...empty,
        name: "example-lead-b",
        group: "leads",
        tasks: [
          {
            ...task,
            key: "EX-20",
            title: "Example stale task",
            state: "doing",
            phase: "in_progress",
            holdReason: null,
            forMaintainer: false,
            stale: true,
            updatedAt: epoch - 6 * 86400,
          },
        ],
        counts: { ...empty.counts, inProgress: 1, stale: 1 },
      },
      {
        ...empty,
        name: "example-lead-c",
        group: "leads",
        pulls: base.pulls.map((p) => ({
          ...p,
          number: 2,
          url: "https://github.com/example-org/example-repo/pull/2",
          title: "Example pull request 2",
          agent: "example-lead-c",
        })),
        counts: { ...empty.counts, pulls: 1, forMaintainer: 1 },
      },
      { ...empty, name: "example-lead-d", group: "leads" },
      { ...empty, name: "example-extra", group: null, kind: "extra" },
    );
  }
  if (state === "roster") {
    const extra = work.owners.at(-1);
    if (!extra) throw new Error("missing owner fixture");
    work.owners.push({
      ...extra,
      name: "example-monitor",
      group: "monitors",
      session: { state: "not running", since: null, title: null },
    });
  }
  if (state === "plans") {
    const base = work.owners[0];
    if (!base) throw new Error("missing owner fixture");
    const empty = {
      ...base,
      tasks: [],
      pulls: [],
      workers: [],
      counts: { inProgress: 0, blocked: 0, forMaintainer: 0, pulls: 0, workers: 0, stale: 0 },
    };
    const planTask = (
      key: string,
      title: string,
      overrides: Partial<(typeof base.tasks)[number]> = {},
    ) => ({
      ...task,
      key,
      title,
      state: "ready",
      phase: "ready",
      holdReason: null,
      forMaintainer: false,
      stale: false,
      step: null,
      project: "alpha",
      waitsFor: null,
      ...overrides,
    });
    work.projects = [
      { name: "alpha", owner: "example-lead-a", repos: ["example-owner/example-repo"] },
      { name: "beta", owner: "example-lead-b", repos: ["example-org/beta"] },
      { name: "gamma", owner: "example-lead-c", repos: null },
      { name: "delta", owner: "example-lead-c", repos: ["example-org/delta"] },
    ];
    work.owners = [
      {
        ...base,
        name: "alpha",
        group: "stewards",
        counts: { ...empty.counts, inProgress: 1, pulls: 1, workers: 1 },
        tasks: [
          planTask("ST-1", "Keep fleet health checks green", {
            state: "doing",
            phase: "in_progress",
            step: 2,
            project: "alpha",
          }),
          planTask("ST-2", "Review overnight dispatch metrics", {
            state: "ready",
            phase: "ready",
            step: 1,
            project: "alpha",
            waitsFor: [{ key: "AL-1", title: "Ship parser extension", state: "doing" }],
          }),
        ],
      },
      {
        ...empty,
        name: "example-lead-a",
        group: "leads",
        session: { state: "working", since: epoch - 1200, title: "Building lead plans" },
        counts: { ...empty.counts, inProgress: 1, blocked: 1, pulls: 1, workers: 1 },
        pulls: base.pulls,
        workers: base.workers,
        tasks: [
          planTask("AL-1", "Ship parser extension", {
            state: "doing",
            phase: "in_progress",
            step: 1,
            project: "alpha",
          }),
          planTask("AL-2", "Add parallel step layout", {
            state: "ready",
            phase: "ready",
            step: 2,
            project: "alpha",
          }),
          planTask("AL-3", "Render prerequisite badges", {
            state: "ready",
            phase: "ready",
            step: 2,
            project: "alpha",
            waitsFor: [{ key: "AL-1", title: "Ship parser extension", state: "doing" }],
          }),
          planTask("AL-4", "Add Projects overview tab", {
            state: "blocked",
            phase: "blocked",
            step: 3,
            project: "alpha",
            waitsFor: [
              { key: "AL-2", title: "Add parallel step layout", state: "ready" },
              { key: "AL-3", title: "Render prerequisite badges", state: "ready" },
            ],
          }),
          planTask("AL-5", "Backfill older fixture notes", {
            state: "inbox",
            phase: "ready",
            step: null,
            project: "alpha",
          }),
        ],
      },
      {
        ...empty,
        name: "example-lead-b",
        group: "leads",
        session: { state: "idle", since: epoch - 3600, title: "Triaging backlog" },
        counts: { ...empty.counts, blocked: 1 },
        tasks: [
          planTask("BT-1", "Investigate timeout on retry", {
            state: "ready",
            phase: "ready",
            step: null,
            project: "beta",
          }),
          planTask("BT-2", "Clarify config migration path", {
            state: "blocked",
            phase: "blocked",
            step: null,
            project: "beta",
          }),
        ],
      },
      {
        ...empty,
        name: "example-lead-c",
        group: "leads",
        session: { state: "idle", since: epoch - 7200, title: null },
      },
    ];
    work.unowned = {
      count: 0,
      counts: { inProgress: 0, blocked: 0, forMaintainer: 0, pulls: null, workers: null, stale: 0 },
      tasks: [],
    };
  }
  const snapshots = { pulls, work };
  const shown = state.startsWith("todo-list")
    ? listSnapshots(state, snapshots)
    : state.startsWith("todo")
      ? todoSnapshots(state, snapshots)
      : snapshots;
  const result = <T>(value: T): Promise<T> =>
    state === "loading" ? new Promise(() => {}) : Promise.resolve(value);
  return {
    waiting: waitingClient(state, shown.work),
    work: () =>
      result({
        serverTime: time,
        work:
          state === "error" || pace === "source-error" ? failed : ok(structuredClone(shown.work)),
      }),
    fleet: () => result(fleet),
    recent: () => result(recent),
    usage: () => result(usageAnswer),
    limits: () => result(limitsFor(limits)),
    standards: () => result(standardsFor(standards, time, epoch)),
    models: () => result(modelsFor(models, time, epoch)),
    clock: () => result(clock),
    clockTriggers: () => result(triggers),
    pulls: () => result(shown.pulls),
    clockLog: () => result({ serverTime: time, log: ok({ entries: [], nextBefore: null }) }),
    clockTrace: (id) => {
      const index = Number(id.replace("example-trigger-", "")) || 0;
      return result({
        serverTime: time,
        trace: ok({
          trigger: {
            id,
            at: epoch - index,
            kind: "schedule",
            source: "clock",
            target: "alpha",
            actions: [`event:${index + 1}`],
          },
          actions: [
            {
              ...entry,
              id: `event:${index + 1}`,
              at: epoch - index,
              triggerId: id,
              action: "restart",
              outcome: "fired",
              job: null,
              exit: null,
              durationMs: null,
            },
          ],
          links: { bellhopSessionIds: [], bellhopMessageIds: [], callboardMessageIds: [] },
        }),
      });
    },
  };
}
