import type { PullsResponse, WorkResponse } from "../shared/api";
import { Part } from "./Part";
import { type Row as PullEntry, reviewText, safePullUrl } from "./pullRows";
import { Banner, nowOf, useReportFreshness } from "./shell";
import { unixAgo, waitingAge } from "./time";
import {
  knownText,
  type ListedItem,
  listGroups,
  listSummary,
  proposalPath,
  pullWord,
  selectList,
  selectTodo,
  type Tally,
  type TodoPulls,
  type TodoTask,
  type TodoTasks,
  taskLink,
  taskWord,
  todoSummary,
  type WaitingEntry,
  type WaitingList,
} from "./todo";
import {
  Card,
  CardGrid,
  CopyText,
  EmptyState,
  PageHeader,
  Pill,
  Row,
  RowList,
  SourceError,
  Stat,
} from "./ui";
import type { PollState } from "./usePoll";

const POLL_MS = 30_000;

function Pending({ failed }: { failed: boolean }) {
  return <EmptyState tick={false}>{failed ? "Could not be loaded" : "Loading…"}</EmptyState>;
}

export function PullItem({ row: { pull, displayRepo }, now }: { row: PullEntry; now: number }) {
  return (
    <Row
      title={pull.title}
      href={safePullUrl(pull)}
      linkLabel={`${pull.title} · ${displayRepo} #${pull.number}`}
      pill={<Pill tone="attention">{pullWord(pull)}</Pill>}
      age={`updated ${unixAgo(pull.updatedAt, now)}`}
      meta={[
        <code key="repo" className="ui-mono">
          {displayRepo}
        </code>,
        `#${pull.number}`,
        pull.agent ?? "no owner",
        pull.state === "draft" ? "draft" : null,
        pull.checks === "none" ? null : `checks ${pull.checks}`,
      ]}
      extra={
        pull.answers.maintainer === true && pull.maintainerText
          ? reviewText(pull.maintainerText)
          : null
      }
    />
  );
}

function PullList({ pulls, now }: { pulls: TodoPulls; now: number }) {
  if (pulls.rows.length === 0)
    return pulls.complete ? (
      <EmptyState>Nothing waiting for you</EmptyState>
    ) : (
      <EmptyState tick={false}>None found in the repositories that could be read</EmptyState>
    );
  return (
    <RowList>
      {pulls.rows.map((row) => (
        <PullItem key={`${row.repo}#${row.pull.number}`} row={row} now={now} />
      ))}
    </RowList>
  );
}

export function TaskItem({ item: { task, owner }, now }: { item: TodoTask; now: number }) {
  const link = taskLink(task.link);
  return (
    <Row
      title={
        <>
          <code className="ui-mono">{task.key}</code> · {task.title}
          {link?.kind === "web" ? <span aria-hidden="true"> ↗</span> : null}
        </>
      }
      href={link?.kind === "web" ? link.value : undefined}
      pill={<Pill tone={task.phase === "blocked" ? "neutral" : "attention"}>{taskWord(task)}</Pill>}
      age={`updated ${unixAgo(task.updatedAt, now)}`}
      meta={[
        owner ?? "unassigned",
        link?.kind === "path" ? <CopyText key={link.value} text={link.value} /> : null,
        link?.kind === "text" ? link.value : null,
      ]}
      extra={task.holdReason}
    />
  );
}

function ListItem({ item, now }: { item: WaitingEntry; now: number }) {
  const link = taskLink(item.url);
  const path = link?.kind === "path" ? link.value : proposalPath(item.reason);
  return (
    <Row
      title={
        <>
          {item.title}
          {link?.kind === "web" ? <span aria-hidden="true"> ↗</span> : null}
        </>
      }
      href={link?.kind === "web" ? link.value : undefined}
      age={waitingAge(item.since, now)}
      meta={[
        <code key="key" className="ui-mono">
          {item.key}
        </code>,
        item.owner,
        link?.kind === "text" ? link.value : null,
        path ? <CopyText key={path} text={path} /> : null,
      ]}
      extra={item.reason === path ? null : item.reason}
    />
  );
}

export const listItems = (items: ListedItem[], now: number) =>
  items.map(({ item }, index) => (
    // biome-ignore lint/suspicious/noArrayIndexKey: a repeated key must not drop a row
    <ListItem key={index} item={item} now={now} />
  ));

export function ListGap({ list }: { list: WaitingList }) {
  if (list.total.complete) return null;
  return (
    <SourceError
      heading="Some sources could not be read"
      command="slimemold work"
      message={list.problems.join("\n") || "No details given"}
    />
  );
}

function GroupList({
  items,
  complete,
  now,
}: {
  items: ListedItem[];
  complete: boolean;
  now: number;
}) {
  if (items.length === 0)
    return complete ? (
      <EmptyState>Nothing waiting for you</EmptyState>
    ) : (
      <EmptyState tick={false}>None found in what could be read</EmptyState>
    );
  const open = items.filter(({ onHold }) => !onHold);
  const held = items.filter(({ onHold }) => onHold);
  return (
    <>
      {open.length === 0 ? <EmptyState>Nothing to decide now</EmptyState> : null}
      <RowList>
        {listItems(open, now)}
        {held.length > 0 ? (
          <Row
            title={`On hold (${held.length})`}
            details={<RowList>{listItems(held, now)}</RowList>}
          />
        ) : null}
      </RowList>
    </>
  );
}

const taskItems = (items: TodoTask[], now: number) =>
  items.map((item, index) => (
    // biome-ignore lint/suspicious/noArrayIndexKey: task display keys are not unique
    <TaskItem key={index} item={item} now={now} />
  ));

export function TaskSource({ tasks }: { tasks: TodoTasks }) {
  if (tasks.status === "unconfigured")
    return <EmptyState tick={false}>Tasks are not configured</EmptyState>;
  if (tasks.status === "ok") return null;
  return (
    <SourceError
      source="Task"
      command="slimemold work"
      message={`Task source status: ${tasks.status}`}
    />
  );
}

function TaskList({ tasks, now }: { tasks: TodoTasks; now: number }) {
  if (tasks.status !== "ok") return <TaskSource tasks={tasks} />;
  if (tasks.listed === 0) return <EmptyState>Nothing waiting for you</EmptyState>;
  return (
    <>
      {tasks.open.length === 0 ? <EmptyState>Nothing to decide now</EmptyState> : null}
      <RowList>
        {taskItems(tasks.open, now)}
        {tasks.onHold.length > 0 ? (
          <Row
            title={`On hold (${tasks.onHold.length})`}
            details={<RowList>{taskItems(tasks.onHold, now)}</RowList>}
          />
        ) : null}
      </RowList>
    </>
  );
}

function WaitingStat({ total, unknownHint }: { total: Tally; unknownHint: string }) {
  return (
    <Stat
      value={knownText(total)}
      label="Waiting for you"
      tone={total.count > 0 ? "attention" : undefined}
      unknownHint={unknownHint}
    />
  );
}

function ListView({
  list,
  work,
  localNow,
}: {
  list: WaitingList;
  work: PollState<WorkResponse>;
  localNow: number;
}) {
  useReportFreshness(POLL_MS, work);
  const part = work.data?.work;
  const now = nowOf(work, localNow);
  return (
    <>
      <Banner errors={[work]} localNow={localNow} />
      <PageHeader
        title="Todo"
        summary={listSummary(list)}
        stats={<WaitingStat total={list.total} unknownHint="Sources unreadable" />}
      />
      {part?.ok && (part.stale || part.warnings.length > 0) ? (
        <Part part={part} now={now}>
          {() => null}
        </Part>
      ) : null}
      <ListGap list={list} />
      <CardGrid>
        {listGroups(list).map((group) => (
          <Card key={group.title} title={group.title} count={knownText(group.tally)}>
            <GroupList items={group.items} complete={group.tally.complete} now={now} />
          </Card>
        ))}
      </CardGrid>
    </>
  );
}

type TodoProps = {
  pulls: PollState<PullsResponse>;
  work: PollState<WorkResponse>;
  localNow: number;
};

export function TodoView(props: TodoProps) {
  const list = selectList(props.work.data);
  return list ? (
    <ListView list={list} work={props.work} localNow={props.localNow} />
  ) : (
    <SplitView {...props} />
  );
}

function SplitView({ pulls, work, localNow }: TodoProps) {
  useReportFreshness(POLL_MS, pulls, work);
  const todo = selectTodo(pulls.data, work.data);
  const loading = [pulls, work].some(({ data, error }) => data === null && !error);
  const { listed, count } = todo.tasks;
  return (
    <>
      <Banner errors={[pulls, work]} localNow={localNow} />
      <PageHeader
        title="Todo"
        summary={todoSummary(todo, loading)}
        stats={
          <WaitingStat
            total={todo.total}
            unknownHint={loading ? "Still loading" : "Sources unreadable"}
          />
        }
      />
      <CardGrid>
        <Card
          title="Pull requests for you"
          count={knownText(todo.pulls)}
          action={{ href: "#prs", label: "Open PRs" }}
        >
          {pulls.data ? (
            <Part part={pulls.data.pulls} now={nowOf(pulls, localNow)}>
              {() => <PullList pulls={todo.pulls} now={nowOf(pulls, localNow)} />}
            </Part>
          ) : (
            <Pending failed={Boolean(pulls.error)} />
          )}
        </Card>
        <Card
          title="Decisions and tasks for you"
          count={todo.tasks.status === "unconfigured" ? undefined : knownText(todo.tasks)}
          action={{ href: "#status", label: "Open Status" }}
          footer={count > listed ? `Showing ${listed} of ${count}` : undefined}
        >
          {work.data ? (
            <Part part={work.data.work} now={nowOf(work, localNow)}>
              {() => <TaskList tasks={todo.tasks} now={nowOf(work, localNow)} />}
            </Part>
          ) : (
            <Pending failed={Boolean(work.error)} />
          )}
        </Card>
      </CardGrid>
    </>
  );
}
