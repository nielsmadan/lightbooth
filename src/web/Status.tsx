import type { WorkSnapshot } from "../shared/api";
import type { Client } from "./api";
import { groupByOwnerGroup } from "./groups";
import { Part } from "./Part";
import { PullRow } from "./Pulls";
import { PhasePill, phaseRail, plural, sentence } from "./pills";
import { Banner, Loading, nowOf, useReportFreshness } from "./shell";
import { ago, unixIso } from "./time";
import {
  Card,
  CardColumn,
  CardGrid,
  Chip,
  ChipList,
  EmptyState,
  type IconName,
  PageHeader,
  Pill,
  Row,
  RowList,
  Stat,
  Subsection,
  type Tone,
} from "./ui";
import { usePoll } from "./usePoll";

const age = (at: number | null, now: number) =>
  at === null || !Number.isFinite(at) || Math.abs(at) > 8640000000000 ? "—" : ago(unixIso(at), now);
type Owner = WorkSnapshot["owners"][number];
type Task = Owner["tasks"][number];
type CountKey = "forMaintainer" | "inProgress" | "blocked";

const total = (work: WorkSnapshot, key: CountKey): number | null => {
  const counts = [
    ...work.owners.map((owner) => owner.counts[key]),
    ...(work.sources.tasks?.status === "unconfigured" ? [] : [work.unowned.counts[key]]),
  ];
  return counts.some((value) => value === null)
    ? null
    : counts.reduce<number>((sum, value) => sum + (value ?? 0), 0);
};
export const totalWaiting = (work: WorkSnapshot): number | null => total(work, "forMaintainer");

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

function TaskRow({ task, now, threshold }: { task: Task; now: number; threshold: number | null }) {
  return (
    <Row
      icon="task"
      tone={task.forMaintainer ? "attention" : task.state === "blocked" ? "warn" : undefined}
      title={task.title}
      pill={
        task.forMaintainer ? (
          waitingPill
        ) : (
          <Pill
            tone={task.state === "blocked" ? "warn" : "neutral"}
            icon={task.state ? (TASK_ICONS[task.state] ?? null) : "unknown"}
          >
            {task.state ? sentence(task.state.replaceAll("_", " ")) : "State unknown"}
          </Pill>
        )
      }
      age={`updated ${age(task.updatedAt, now)}`}
      meta={[
        <code key="key" className="ui-mono">
          {task.key}
        </code>,
        task.forMaintainer ? (task.state ?? "state —") : null,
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
}: {
  tasks: Task[];
  now: number;
  threshold: number | null;
}) {
  return (
    <RowList limit={Math.max(10, tasks.findLastIndex((task) => task.forMaintainer) + 1)}>
      {tasks.map((task, index) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: task display keys are not unique
        <TaskRow key={index} task={task} now={now} threshold={threshold} />
      ))}
    </RowList>
  );
}

type CountLook = readonly [IconName, Exclude<Tone, "neutral">?];
type CountItem = { text: string; look: CountLook };

function countItems(counts: Owner["counts"], taskStatus: string): CountItem[] {
  const taskNote = TASK_STATUS[taskStatus];
  const items: (readonly [number | null, string, string, CountLook])[] = [
    ...(taskNote
      ? []
      : ([
          [counts.inProgress, "in progress", "in progress", ["play", "info"]],
          [counts.blocked, "blocked", "blocked", ["pause", "warn"]],
        ] as const)),
    [counts.forMaintainer, "waiting for you", "waiting for you", ["bell", "attention"]],
    [counts.pulls, "open PR", "open PRs", ["pull"]],
    [counts.workers, "running spore", "running spores", ["session", "ok"]],
  ];
  return [
    ...(taskNote ? [{ text: taskNote.toLowerCase(), look: ["alert"] as const }] : []),
    ...items
      .filter(([value]) => value !== 0)
      .map(([value, one, many, [icon, tone]]) => ({
        text: plural(value, one, many),
        look: [icon, value === null ? undefined : tone] as const,
      })),
    ...(counts.stale ? [{ text: `${counts.stale} stale`, look: ["wait", "warn"] as const }] : []),
  ];
}

const countChips = (items: CountItem[]) =>
  items.map(({ text, look: [icon, tone] }) => (
    <Chip key={text} icon={icon} tone={tone}>
      {text}
    </Chip>
  ));

function OwnerDetails({
  owner,
  maintainer,
  now,
  threshold,
  taskStatus,
}: {
  owner: Owner;
  maintainer: string | null;
  now: number;
  threshold: number | null;
  taskStatus: string;
}) {
  const complete = taskStatus === "ok" && countItems(owner.counts, taskStatus).length === 0;
  const empty = owner.tasks.length + owner.pulls.length + owner.workers.length === 0;
  return (
    <>
      {owner.session?.title ? <span>{owner.session.title}</span> : null}
      {owner.tasks.length ? (
        <Subsection title="Tasks" icon="task" count={owner.tasks.length}>
          <Tasks tasks={owner.tasks} now={now} threshold={threshold} />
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
}: {
  owner: Owner;
  maintainer: string | null;
  now: number;
  threshold: number | null;
  taskStatus: string;
}) {
  const { session, counts } = owner;
  const items = countItems(counts, taskStatus);
  return (
    <Row
      icon="fleet"
      tone={counts.forMaintainer ? "attention" : phaseRail(session?.state)}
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
      details={
        <OwnerDetails
          owner={owner}
          maintainer={maintainer}
          now={now}
          threshold={threshold}
          taskStatus={taskStatus}
        />
      }
    />
  );
}

function Unassigned({
  work,
  now,
  taskStatus,
}: {
  work: WorkSnapshot;
  now: number;
  taskStatus: string;
}) {
  const { count, counts, tasks } = work.unowned;
  if (taskStatus !== "ok") {
    return <EmptyState tick={false}>{TASK_STATUS[taskStatus] ?? `Tasks ${taskStatus}`}</EmptyState>;
  }
  if (count === 0) return <EmptyState>No unassigned tasks</EmptyState>;
  const items = countItems({ ...counts, pulls: 0, workers: 0 }, taskStatus);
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
      {tasks.length ? <Tasks tasks={tasks} now={now} threshold={work.staleAfterDays} /> : null}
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
            title={sentence(name)}
            pill={source.status === "ok" ? null : <Pill tone={tone}>{label}</Pill>}
            age={
              source.readAt === null && source.status !== "ok"
                ? null
                : `read ${age(source.readAt, now)}`
            }
          />
        );
      })}
    </RowList>
  );
}

export function Status({
  work,
  now,
  maintainer = null,
}: {
  work: WorkSnapshot;
  now: number;
  maintainer?: string | null;
}) {
  const waiting = totalWaiting(work);
  const blocked = total(work, "blocked");
  const taskStatus = work.sources.tasks?.status ?? "unreadable";
  return (
    <>
      <PageHeader
        title="Status"
        icon="status"
        domain="tasks"
        summary={`Open work of ${plural(work.owners.length, "owner")}${
          taskStatus === "unconfigured" ? ", from pull requests only, tasks not configured" : ""
        }`}
        stats={
          <>
            <Stat
              icon="bell"
              value={waiting}
              label="Waiting for you"
              tone={waiting ? "attention" : undefined}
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
                      Number((b.counts.forMaintainer ?? 0) > 0) -
                      Number((a.counts.forMaintainer ?? 0) > 0),
                  )
                  .map((owner) => (
                    <OwnerRow
                      key={owner.name}
                      owner={owner}
                      maintainer={maintainer}
                      now={now}
                      threshold={work.staleAfterDays}
                      taskStatus={taskStatus}
                    />
                  ))}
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
            <Unassigned work={work} now={now} taskStatus={taskStatus} />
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
  client,
  localNow,
  maintainer,
}: {
  client: Client;
  localNow: number;
  maintainer: string | null;
}) {
  const work = usePoll(client.work, 30_000, 45_000);
  useReportFreshness(30_000, work);
  return (
    <>
      <Banner errors={[work]} localNow={localNow} />
      {work.data?.work.ok ? (
        <Part part={work.data.work} now={nowOf(work, localNow)}>
          {(data) => <Status work={data} now={nowOf(work, localNow)} maintainer={maintainer} />}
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
