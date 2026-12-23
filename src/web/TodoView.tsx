import type { PullsResponse, WorkResponse } from "../shared/api";
import { Part } from "./Part";
import { type Row as PullEntry, reviewText, safePullUrl } from "./pullRows";
import { Banner, nowOf, useReportFreshness } from "./shell";
import { unixAgo } from "./time";
import {
  knownText,
  pullWord,
  selectTodo,
  type TodoPulls,
  type TodoTask,
  type TodoTasks,
  taskLink,
  taskWord,
  todoSummary,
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

export function TodoView({
  pulls,
  work,
  localNow,
}: {
  pulls: PollState<PullsResponse>;
  work: PollState<WorkResponse>;
  localNow: number;
}) {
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
          <Stat
            value={knownText(todo.total)}
            label="Waiting for you"
            tone={todo.total.count > 0 ? "attention" : undefined}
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
