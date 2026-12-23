import type { WorkSnapshot } from "../shared/api";
import type { Client } from "./api";
import { Part } from "./Part";
import { PullRow } from "./Pulls";
import { PhasePill, plural, sentence } from "./pills";
import { Banner, Loading, nowOf, useReportFreshness } from "./shell";
import { ago, unixIso } from "./time";
import {
  Card,
  CardColumn,
  CardGrid,
  EmptyState,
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

function TaskRow({ task, now, threshold }: { task: Task; now: number; threshold: number | null }) {
  return (
    <Row
      title={task.title}
      pill={
        task.forMaintainer ? (
          waitingPill
        ) : (
          <Pill tone={task.state === "blocked" ? "warn" : "neutral"}>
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
        task.holdReason,
        task.stale && threshold !== null ? `no update for ${threshold} days` : null,
      ]}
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

function countItems(counts: Owner["counts"], taskStatus: string): string[] {
  const taskNote = TASK_STATUS[taskStatus];
  const items: (readonly [number | null, string, string])[] = [
    ...(taskNote
      ? []
      : ([
          [counts.inProgress, "in progress", "in progress"],
          [counts.blocked, "blocked", "blocked"],
        ] as const)),
    [counts.forMaintainer, "waiting for you", "waiting for you"],
    [counts.pulls, "open PR", "open PRs"],
    [counts.workers, "running spore", "running spores"],
  ];
  return [
    ...(taskNote ? [taskNote.toLowerCase()] : []),
    ...items.filter(([value]) => value !== 0).map((item) => plural(...item)),
    ...(counts.stale ? [`${counts.stale} stale`] : []),
  ];
}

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
        <Subsection title="Tasks" count={owner.tasks.length}>
          <Tasks tasks={owner.tasks} now={now} threshold={threshold} />
        </Subsection>
      ) : null}
      {owner.pulls.length ? (
        <Subsection title="Pull requests" count={owner.pulls.length}>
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
        <Subsection title="Running spores" count={owner.workers.length}>
          <RowList>
            {owner.workers.map((worker, index) => (
              <Row
                // biome-ignore lint/suspicious/noArrayIndexKey: worker rows have no unique identifier
                key={index}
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
      title={owner.name}
      pill={
        <>
          {counts.forMaintainer ? waitingPill : null}
          {session ? <PhasePill phase={session.state} /> : <Pill>Session unknown</Pill>}
        </>
      }
      age={session ? age(session.since, now) : null}
      meta={items.length ? items : ["no open work"]}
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
  return (
    <>
      <span>
        {countItems({ ...counts, pulls: 0, workers: 0 }, taskStatus).join(" · ") ||
          plural(count, "task")}
      </span>
      {count === null || count > tasks.length ? (
        <span>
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

function Sources({ sources, now }: { sources: WorkSnapshot["sources"]; now: number }) {
  return (
    <RowList>
      {Object.entries(sources).map(([name, source]) => {
        const [tone, label] = SOURCE_STATES[source.status] ?? ["warn", sentence(source.status)];
        return (
          <Row
            key={name}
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

const GROUPS = [
  { label: "Stewards", test: (owner: Owner) => owner.group === "stewards" },
  { label: "Leads", test: (owner: Owner) => owner.group === "leads" },
  {
    label: "Other",
    test: (owner: Owner) => owner.group !== "stewards" && owner.group !== "leads",
  },
];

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
  const taskStatus = work.sources.tasks?.status ?? "unreadable";
  return (
    <>
      <PageHeader
        title="Status"
        summary={`Open work of ${plural(work.owners.length, "owner")}${
          taskStatus === "unconfigured" ? ", from pull requests only, tasks not configured" : ""
        }`}
        stats={
          <>
            <Stat
              value={waiting}
              label="Waiting for you"
              tone={waiting ? "attention" : undefined}
              unknownHint="Some counts could not be read"
            />
            <Stat value={total(work, "inProgress")} label="In progress" />
            <Stat value={total(work, "blocked")} label="Blocked" />
          </>
        }
      />
      <CardGrid>
        <CardColumn span={8}>
          {GROUPS.map((group) => {
            const owners = work.owners
              .filter(group.test)
              .toSorted(
                (a, b) =>
                  Number((b.counts.forMaintainer ?? 0) > 0) -
                  Number((a.counts.forMaintainer ?? 0) > 0),
              );
            return owners.length ? (
              <Card key={group.label} title={group.label} count={owners.length}>
                <RowList>
                  {owners.map((owner) => (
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
            ) : null;
          })}
        </CardColumn>
        <CardColumn span={4}>
          <Card title="Unassigned" count={taskStatus === "ok" ? work.unowned.count : undefined}>
            <Unassigned work={work} now={now} taskStatus={taskStatus} />
          </Card>
          <Card title="Sources">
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
          <PageHeader title="Status" summary="Open work by owner" />
          {work.data ? (
            <Card title="Open work">
              <Part part={work.data.work} now={nowOf(work, localNow)}>
                {() => null}
              </Part>
            </Card>
          ) : (
            <Loading name="Open work" />
          )}
        </>
      )}
    </>
  );
}
