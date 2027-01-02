import type { PullsResponse, WorkResponse, WorkSnapshot } from "../shared/api";
import { groupByOwnerGroup } from "./groups";
import { Part } from "./Part";
import { PullRow } from "./Pulls";
import { PhasePill, phaseRail, plural, sentence } from "./pills";
import { Banner, Loading, nowOf, useReportFreshness } from "./shell";
import { unixMs } from "./time";
import {
  knownText,
  selectList,
  selectTodo,
  type Tally,
  type Todo,
  tallyText,
  type WaitingList,
} from "./todo";
import {
  Card,
  CardColumn,
  CardGrid,
  Chip,
  ChipList,
  EmptyState,
  hasPlanData,
  type IconName,
  PageHeader,
  Pill,
  Plan,
  type PlanTask,
  pullStateChip,
  Row,
  RowList,
  Stat,
  Subsection,
  type Tone,
} from "./ui";
import type { PollState } from "./usePoll";
import { When } from "./When";

const age = (at: number | null, now: number, before?: string) => (
  <When before={before} at={unixMs(at)} now={now} />
);
type Owner = WorkSnapshot["owners"][number];
type Task = Owner["tasks"][number];
type CountKey = "inProgress" | "blocked";

const total = (work: WorkSnapshot, key: CountKey): number | null => {
  const counts = [
    ...work.owners.map((owner) => owner.counts[key]),
    ...(work.sources.tasks?.status === "unconfigured" ? [] : [work.unowned.counts[key]]),
  ];
  return counts.some((value) => value === null)
    ? null
    : counts.reduce<number>((sum, value) => sum + (value ?? 0), 0);
};
export function totalWaiting(
  work: WorkSnapshot,
  pulls: PullsResponse | null = null,
): number | null {
  const workResponse: WorkResponse = {
    serverTime: "",
    work: { ok: true, data: work, fetchedAt: "", warnings: [], stale: null },
  };
  const list = selectList(workResponse);
  const tally = list ? list.total : selectTodo(pulls, workResponse).total;
  return tally.count === 0 && !tally.complete ? null : tally.count;
}

function ownerWaiting(
  owner: Owner,
  list: WaitingList | null,
  todo: Todo | null,
): { waiting: Tally; onHold: number } {
  if (list) {
    const items = list.items.filter(({ item }) => item.owner === owner.name);
    return {
      waiting: {
        count: items.filter(({ onHold }) => !onHold).length,
        complete: list.total.complete,
      },
      onHold: items.filter(({ onHold }) => onHold).length,
    };
  }
  const openTasks = todo?.tasks.open.filter((t) => t.owner === owner.name).length ?? 0;
  const onHold = todo?.tasks.onHold.filter((t) => t.owner === owner.name).length ?? 0;
  const openPulls = todo?.pulls.rows.filter(({ pull }) => pull.agent === owner.name).length ?? 0;
  const complete =
    (todo?.tasks.complete ?? false) &&
    (todo?.pulls.complete ?? false) &&
    owner.counts.forMaintainer !== null;
  return { waiting: { count: openTasks + openPulls, complete }, onHold };
}

function unownedWaiting(
  work: WorkSnapshot,
  list: WaitingList | null,
  todo: Todo | null,
): { waiting: Tally; onHold: number } {
  if (list) {
    const items = list.items.filter(({ item }) => item.kind === "task" && item.owner === null);
    return {
      waiting: {
        count: items.filter(({ onHold }) => !onHold).length,
        complete: list.total.complete,
      },
      onHold: items.filter(({ onHold }) => onHold).length,
    };
  }
  const openTasks = todo?.tasks.open.filter((t) => t.owner === null).length ?? 0;
  const onHold = todo?.tasks.onHold.filter((t) => t.owner === null).length ?? 0;
  const loose = work.unowned.tasks.filter((task) => task.forMaintainer).length;
  const unlisted = Math.max(0, (work.unowned.counts.forMaintainer ?? 0) - loose);
  const complete = (todo?.tasks.complete ?? false) && work.unowned.counts.forMaintainer !== null;
  return { waiting: { count: openTasks + unlisted, complete }, onHold };
}

const TASK_STATUS: Partial<Record<string, string>> = {
  unconfigured: "Tasks not configured",
  unreadable: "Tasks unreadable",
};
const waitingPill = <Pill tone="attention">Waiting for you</Pill>;
const TASK_ICONS: Partial<Record<string, IconName>> = {
  blocked: "pause",
  doing: "play",
  in_progress: "play",
  inbox: "inbox",
  ready: "check",
};

function TaskRow({
  task,
  now,
  threshold,
  snoozed,
}: {
  task: Task;
  now: number;
  threshold: number | null;
  snoozed: boolean;
}) {
  const held = task.phase === "blocked";
  const waiting = task.forMaintainer && !held && !snoozed;
  return (
    <Row
      icon="task"
      tone={waiting ? "attention" : task.state === "blocked" || held ? "warn" : undefined}
      title={task.title}
      pill={
        waiting ? (
          waitingPill
        ) : snoozed ? (
          <Pill icon="snooze">Snoozed</Pill>
        ) : task.forMaintainer && held ? (
          <Pill tone="warn" icon="pause">
            On hold
          </Pill>
        ) : (
          <Pill
            tone={task.state === "blocked" ? "warn" : "neutral"}
            icon={task.state ? (TASK_ICONS[task.state] ?? null) : "unknown"}
          >
            {task.state ? sentence(task.state.replaceAll("_", " ")) : "State unknown"}
          </Pill>
        )
      }
      age={age(task.updatedAt, now, "updated ")}
      meta={[
        <code key="key" className="ui-mono">
          {task.key}
        </code>,
        task.forMaintainer ? (task.state ?? "state —") : null,
        pullStateChip(task.pullState),
        task.stale && threshold !== null ? (
          <Chip key="stale" icon="wait" tone="warn">
            no update for {threshold} days
          </Chip>
        ) : null,
      ]}
      extra={task.holdReason}
    />
  );
}

function Tasks({
  tasks,
  now,
  threshold,
  snoozed,
}: {
  tasks: Task[];
  now: number;
  threshold: number | null;
  snoozed: ReadonlySet<string>;
}) {
  return (
    <RowList limit={Math.max(10, tasks.findLastIndex((task) => task.forMaintainer) + 1)}>
      {tasks.map((task, index) => (
        <TaskRow
          // biome-ignore lint/suspicious/noArrayIndexKey: task display keys are not unique
          key={index}
          task={task}
          now={now}
          threshold={threshold}
          snoozed={task.forMaintainer && snoozed.has(task.key)}
        />
      ))}
    </RowList>
  );
}

type CountLook = readonly [IconName, Exclude<Tone, "neutral">?];
type CountItem = { text: string; look: CountLook };

function countItems(
  counts: Owner["counts"],
  taskStatus: string,
  waiting: Tally,
  onHold: number,
): CountItem[] {
  const taskNote = TASK_STATUS[taskStatus];
  const before: (readonly [number | null, string, string, CountLook])[] = taskNote
    ? []
    : [
        [counts.inProgress, "in progress", "in progress", ["play", "info"]],
        [counts.blocked, "blocked", "blocked", ["pause", "warn"]],
      ];
  const after: (readonly [number | null, string, string, CountLook])[] = [
    [counts.pulls, "open PR", "open PRs", ["pull"]],
    [counts.workers, "running spore", "running spores", ["session", "ok"]],
  ];
  const waitingItem: CountItem[] =
    waiting.count === 0 && waiting.complete
      ? []
      : [
          {
            text: `${tallyText(waiting)} waiting for you`,
            look: waiting.count > 0 ? (["bell", "attention"] as const) : (["bell"] as const),
          },
        ];
  const holdItem: CountItem[] =
    onHold > 0 ? [{ text: `${onHold} on hold`, look: ["pause"] as const }] : [];
  const toChip = ([value, one, many, [icon, tone]]: readonly [
    number | null,
    string,
    string,
    CountLook,
  ]): CountItem => ({
    text: plural(value, one, many),
    look: [icon, value === null ? undefined : tone] as const,
  });
  return [
    ...(taskNote ? [{ text: taskNote.toLowerCase(), look: ["alert"] as const }] : []),
    ...before.filter(([value]) => value !== 0).map(toChip),
    ...waitingItem,
    ...holdItem,
    ...after.filter(([value]) => value !== 0).map(toChip),
    ...(counts.stale ? [{ text: `${counts.stale} stale`, look: ["wait", "warn"] as const }] : []),
  ];
}

const countChips = (items: CountItem[]) =>
  items.map(({ text, look: [icon, tone] }) => (
    <Chip key={text} icon={icon} tone={tone}>
      {text}
    </Chip>
  ));

const toPlanTasks = (tasks: readonly Task[], snoozed: ReadonlySet<string>): PlanTask[] =>
  tasks.map((task) => ({
    key: task.key,
    title: task.title,
    state: task.state,
    phase: task.phase,
    step: task.step,
    project: task.project,
    waitsFor: task.waitsFor,
    pullState: task.pullState,
    forMaintainer: task.forMaintainer,
    snoozed: task.forMaintainer && snoozed.has(task.key),
  }));

function OwnerDetails({
  owner,
  maintainer,
  now,
  threshold,
  taskStatus,
  itemCount,
  snoozed,
  plansAvailable,
}: {
  owner: Owner;
  maintainer: string | null;
  now: number;
  threshold: number | null;
  taskStatus: string;
  itemCount: number;
  snoozed: ReadonlySet<string>;
  plansAvailable: boolean;
}) {
  const complete = taskStatus === "ok" && itemCount === 0;
  const empty = owner.tasks.length + owner.pulls.length + owner.workers.length === 0;
  const planTasks = toPlanTasks(owner.tasks, snoozed);
  return (
    <>
      {owner.session?.title ? <span>{owner.session.title}</span> : null}
      {taskStatus === "ok" && (owner.tasks.length > 0 || !plansAvailable) ? (
        <Subsection
          title="Plan"
          icon="todo"
          count={plansAvailable ? owner.tasks.length : undefined}
        >
          <Plan tasks={planTasks} available={plansAvailable} showProject />
        </Subsection>
      ) : null}
      {!plansAvailable && owner.tasks.length ? (
        <Subsection title="Tasks" icon="task" count={owner.tasks.length}>
          <Tasks tasks={owner.tasks} now={now} threshold={threshold} snoozed={snoozed} />
        </Subsection>
      ) : null}
      {owner.pulls.length ? (
        <Subsection title="Pull requests" icon="pull" count={owner.pulls.length}>
          <RowList>
            {owner.pulls.map((pull) => (
              <PullRow
                key={`${pull.repo}-${pull.number}`}
                row={{ repo: pull.repo, displayRepo: pull.repo, pull }}
                now={now}
                maintainer={maintainer}
                notes={[
                  ...(pull.stale === true ? ["stale"] : []),
                  ...(pull.parked ? [`parked: ${pull.parked.reason}`] : []),
                ]}
              />
            ))}
          </RowList>
        </Subsection>
      ) : null}
      {owner.workers.length ? (
        <Subsection title="Running spores" icon="session" count={owner.workers.length}>
          <RowList>
            {owner.workers.map((worker, index) => (
              <Row
                // biome-ignore lint/suspicious/noArrayIndexKey: worker rows have no unique identifier
                key={index}
                icon="session"
                tone={phaseRail(worker.state)}
                title={worker.task}
                pill={<PhasePill phase={worker.state} />}
                age={age(worker.since, now)}
                meta={[worker.project, worker.profile]}
              />
            ))}
          </RowList>
        </Subsection>
      ) : null}
      {empty ? (
        <EmptyState tick={complete}>
          {complete ? "Nothing open" : "Some work is unavailable"}
        </EmptyState>
      ) : null}
    </>
  );
}

function OwnerRow({
  owner,
  maintainer,
  now,
  threshold,
  taskStatus,
  waiting,
  onHold,
  snoozed,
  plansAvailable,
}: {
  owner: Owner;
  maintainer: string | null;
  now: number;
  threshold: number | null;
  taskStatus: string;
  waiting: Tally;
  onHold: number;
  snoozed: ReadonlySet<string>;
  plansAvailable: boolean;
}) {
  const { session, counts } = owner;
  const items = countItems(counts, taskStatus, waiting, onHold);
  const planTasks = toPlanTasks(owner.tasks, snoozed);
  return (
    <Row
      icon="fleet"
      tone={waiting.count > 0 ? "attention" : phaseRail(session?.state)}
      title={owner.name}
      pill={
        session ? <PhasePill phase={session.state} /> : <Pill icon="unknown">Session unknown</Pill>
      }
      age={
        session && !(session.state === "not running" && session.since === null)
          ? age(session.since, now)
          : null
      }
      meta={items.length ? countChips(items) : ["no open work"]}
      extra={
        taskStatus === "ok" && plansAvailable && planTasks.length > 0 ? (
          <Plan tasks={planTasks} available compact />
        ) : null
      }
      details={
        <OwnerDetails
          owner={owner}
          maintainer={maintainer}
          now={now}
          threshold={threshold}
          taskStatus={taskStatus}
          itemCount={items.length}
          snoozed={snoozed}
          plansAvailable={plansAvailable}
        />
      }
    />
  );
}

function Unassigned({
  work,
  now,
  taskStatus,
  waiting,
  onHold,
  snoozed,
}: {
  work: WorkSnapshot;
  now: number;
  taskStatus: string;
  waiting: Tally;
  onHold: number;
  snoozed: ReadonlySet<string>;
}) {
  const { count, counts, tasks } = work.unowned;
  if (taskStatus !== "ok") {
    return <EmptyState tick={false}>{TASK_STATUS[taskStatus] ?? `Tasks ${taskStatus}`}</EmptyState>;
  }
  if (count === 0) return <EmptyState>No unassigned tasks</EmptyState>;
  const items = countItems({ ...counts, pulls: 0, workers: 0 }, taskStatus, waiting, onHold);
  return (
    <>
      <ChipList>
        {items.length ? countChips(items) : <Chip icon="task">{plural(count, "task")}</Chip>}
      </ChipList>
      {count === null || count > tasks.length ? (
        <span className="ui-muted">
          showing {tasks.length} of {count ?? "—"}
        </span>
      ) : null}
      {tasks.length ? (
        <Tasks tasks={tasks} now={now} threshold={work.staleAfterDays} snoozed={snoozed} />
      ) : null}
    </>
  );
}

const SOURCE_STATES: Partial<Record<string, readonly [Tone, string]>> = {
  unconfigured: ["neutral", "Not configured"],
  unreadable: ["bad", "Unreadable"],
};

const SOURCE_ICONS: Partial<Record<string, IconName>> = {
  tasks: "task",
  pulls: "pull",
  workers: "session",
  sessions: "fleet",
};

const SOURCE_NAMES: Partial<Record<string, string>> = {
  workers: "Spores",
};

function Sources({ sources, now }: { sources: WorkSnapshot["sources"]; now: number }) {
  return (
    <RowList>
      {Object.entries(sources).map(([name, source]) => {
        const [tone, label] = SOURCE_STATES[source.status] ?? ["warn", sentence(source.status)];
        return (
          <Row
            key={name}
            icon={SOURCE_ICONS[name] ?? "sources"}
            tone={source.status === "unreadable" ? "bad" : undefined}
            title={SOURCE_NAMES[name] ?? sentence(name)}
            pill={source.status === "ok" ? null : <Pill tone={tone}>{label}</Pill>}
            age={
              source.readAt === null && source.status !== "ok"
                ? null
                : age(source.readAt, now, "read ")
            }
          />
        );
      })}
    </RowList>
  );
}

export function Status({
  work,
  pulls = null,
  now,
  maintainer = null,
}: {
  work: WorkSnapshot;
  pulls?: PullsResponse | null;
  now: number;
  maintainer?: string | null;
}) {
  const workResponse: WorkResponse = {
    serverTime: "",
    work: { ok: true, data: work, fetchedAt: "", warnings: [], stale: null },
  };
  const list = selectList(workResponse);
  const snoozed = new Set(
    list?.snoozed?.filter(({ kind }) => kind === "task").map(({ key }) => key),
  );
  const todo = list ? null : selectTodo(pulls, workResponse);
  const waitingTotal = list ? list.total : selectTodo(pulls, workResponse).total;
  const heldTotal = list
    ? (list.onHoldCount ?? 0)
    : selectTodo(pulls, workResponse).tasks.onHold.length;
  const blocked = total(work, "blocked");
  const taskStatus = work.sources.tasks?.status ?? "unreadable";
  const plansAvailable = hasPlanData(work);
  const unowned = unownedWaiting(work, list, todo);
  const byOwner = new Map(
    work.owners.map((owner) => [owner.name, ownerWaiting(owner, list, todo)]),
  );
  return (
    <>
      <PageHeader
        title="Status"
        icon="status"
        domain="tasks"
        summary={`Open work of ${plural(work.owners.length, "owner")}${
          taskStatus === "unconfigured" ? ", from pull requests only, tasks not configured" : ""
        }${heldTotal > 0 ? `, ${heldTotal} on hold` : ""}`}
        stats={
          <>
            <Stat
              icon="bell"
              value={knownText(waitingTotal)}
              label="Waiting for you"
              tone={waitingTotal.count > 0 ? "attention" : undefined}
              unknownHint="Some counts could not be read"
            />
            <Stat icon="play" value={total(work, "inProgress")} label="In progress" />
            <Stat
              icon="pause"
              value={blocked}
              label="Blocked"
              tone={blocked ? "warn" : undefined}
            />
          </>
        }
      />
      <CardGrid>
        <CardColumn span={8}>
          {groupByOwnerGroup(work.owners, (owner) => owner.group).map((group) => (
            <Card
              key={group.name}
              title={group.label}
              icon="users"
              domain="fleet"
              count={group.items.length}
            >
              <RowList>
                {group.items
                  .toSorted(
                    (a, b) =>
                      Number((byOwner.get(b.name)?.waiting.count ?? 0) > 0) -
                      Number((byOwner.get(a.name)?.waiting.count ?? 0) > 0),
                  )
                  .map((owner) => {
                    const ownerCounts = byOwner.get(owner.name) ?? {
                      waiting: { count: 0, complete: true },
                      onHold: 0,
                    };
                    return (
                      <OwnerRow
                        key={owner.name}
                        owner={owner}
                        maintainer={maintainer}
                        now={now}
                        threshold={work.staleAfterDays}
                        taskStatus={taskStatus}
                        waiting={ownerCounts.waiting}
                        onHold={ownerCounts.onHold}
                        snoozed={snoozed}
                        plansAvailable={plansAvailable}
                      />
                    );
                  })}
              </RowList>
            </Card>
          ))}
        </CardColumn>
        <CardColumn span={4}>
          <Card
            title="Unassigned"
            icon="unowned"
            domain="tasks"
            count={taskStatus === "ok" ? work.unowned.count : undefined}
          >
            <Unassigned
              work={work}
              now={now}
              taskStatus={taskStatus}
              waiting={unowned.waiting}
              onHold={unowned.onHold}
              snoozed={snoozed}
            />
          </Card>
          <Card title="Sources" icon="sources">
            <Sources sources={work.sources} now={now} />
          </Card>
        </CardColumn>
      </CardGrid>
    </>
  );
}

export function StatusView({
  pulls,
  work,
  localNow,
  maintainer,
}: {
  pulls: PollState<PullsResponse>;
  work: PollState<WorkResponse>;
  localNow: number;
  maintainer: string | null;
}) {
  const list = selectList(work.data ?? null);
  const polls = list ? [work] : [pulls, work];
  useReportFreshness(30_000, ...polls);
  return (
    <>
      <Banner errors={polls} localNow={localNow} />
      {work.data?.work.ok ? (
        <Part part={work.data.work} now={nowOf(work, localNow)}>
          {(data) => (
            <Status
              work={data}
              pulls={pulls.data}
              now={nowOf(work, localNow)}
              maintainer={maintainer}
            />
          )}
        </Part>
      ) : (
        <>
          <PageHeader title="Status" icon="status" domain="tasks" summary="Open work by owner" />
          {work.data ? (
            <Card title="Open work" icon="status" domain="tasks">
              <Part part={work.data.work} now={nowOf(work, localNow)}>
                {() => null}
              </Part>
            </Card>
          ) : (
            <Loading name="Open work" icon="status" domain="tasks" />
          )}
        </>
      )}
    </>
  );
}
