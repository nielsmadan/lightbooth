import { type ReactNode, useState } from "react";
import type { PullsResponse, WaitingActionName, WorkResponse } from "../shared/api";
import { Part } from "./Part";
import { checksChip } from "./Pulls";
import { type Row as PullEntry, reviewText, safePullUrl } from "./pullRows";
import { Banner, nowOf, useReportFreshness } from "./shell";
import { futureText, instantMs, unixMs, waitingText } from "./time";
import {
  botUpdatesSummary,
  isUnknown,
  knownText,
  type ListedItem,
  listGroups,
  listSummary,
  partitionBotPulls,
  proposalPath,
  pullWord,
  type SnoozedEntry,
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
  type WaitingGroupKey,
  type WaitingList,
} from "./todo";
import {
  Card,
  CardGrid,
  Chip,
  Clamp,
  CopyText,
  Disclosure,
  type Domain,
  EmptyState,
  type IconName,
  PageHeader,
  Pill,
  pullStateChip,
  Row,
  RowList,
  SourceError,
  Stat,
} from "./ui";
import type { PollState } from "./usePoll";
import { ActionProblem, ConfirmationPanel, RefreshAction, WaitingAction } from "./WaitingAction";
import { When } from "./When";
import type { WaitingControls, WaitingRefresh } from "./waitingControls";

const POLL_MS = 30_000;

const updated = (seconds: number | null, now: number) => (
  <When before="updated " at={unixMs(seconds)} now={now} unknown="at an unknown time" />
);

function Pending({ failed }: { failed: boolean }) {
  return (
    <EmptyState tick={false} icon={failed ? "alert" : "running"}>
      {failed ? "Could not be loaded" : "Loading…"}
    </EmptyState>
  );
}

export function PullItem({ row: { pull, displayRepo }, now }: { row: PullEntry; now: number }) {
  return (
    <Row
      icon={pull.state === "draft" ? "draft" : "pull"}
      tone="attention"
      title={pull.title}
      href={safePullUrl(pull)}
      linkLabel={`${pull.title} · ${displayRepo} #${pull.number}`}
      pill={
        <Pill tone="attention" icon={pull.waitingFor.kind === "merge" ? "merge" : "review"}>
          {pullWord(pull)}
        </Pill>
      }
      age={updated(pull.updatedAt, now)}
      meta={[
        <Chip key="repo" icon="repo">
          <code className="ui-mono">{displayRepo}</code>
        </Chip>,
        `#${pull.number}`,
        <Chip key="owner" icon="user">
          {pull.agent ?? "no owner"}
        </Chip>,
        pull.state === "draft" ? "draft" : null,
        pull.checks === "none" ? null : checksChip(pull.checks),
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
      icon="task"
      tone={task.phase === "blocked" ? undefined : "attention"}
      title={
        <>
          <code className="ui-mono">{task.key}</code> · {task.title}
        </>
      }
      href={link?.kind === "web" ? link.value : undefined}
      pill={
        <Pill
          tone={task.phase === "blocked" ? "neutral" : "attention"}
          icon={
            task.phase === "blocked" ? "pause" : task.phase === "in_progress" ? "play" : "inbox"
          }
        >
          {taskWord(task)}
        </Pill>
      }
      age={updated(task.updatedAt, now)}
      meta={[
        <Chip key="owner" icon={owner === null ? "unowned" : "user"}>
          {owner ?? "unassigned"}
        </Chip>,
        pullStateChip(task.pullState),
        link?.kind === "path" ? <CopyText key={link.value} text={link.value} /> : null,
        link?.kind === "text" ? link.value : null,
      ]}
      extra={task.holdReason}
    />
  );
}

const KIND_ICONS: Partial<Record<string, IconName>> = { pull: "pull", task: "task", wait: "wait" };

type WaitingPush = NonNullable<WaitingEntry["pushes"]>[number];

function pushSummary(push: WaitingPush): string {
  if (push.cut) {
    if (push.subjects !== null && push.files !== null) return "Commits and files (shortened)";
    return push.subjects !== null ? "Commits (shortened)" : "Files (shortened)";
  }
  const parts = [
    push.subjects !== null
      ? `${push.subjects.length} ${push.subjects.length === 1 ? "commit" : "commits"}`
      : null,
    push.files !== null
      ? `${push.files.length} ${push.files.length === 1 ? "file" : "files"}`
      : null,
  ].filter((part): part is string => part !== null);
  return parts.join(", ");
}

function PushList({ pushes }: { pushes: readonly WaitingPush[] }) {
  const keys = rowKeys(pushes.map((push) => `${push.repository}:${push.branch}:${push.commit}`));
  return (
    <div className="ui-pushes">
      {pushes.map((push, index) => {
        const shortCommit = push.commit.slice(0, 7);
        const label = `Copy push command for ${push.repository} ${push.branch} (${shortCommit})`;
        return (
          <div key={keys[index]} className="ui-push">
            <div className="ui-push-head">
              <Chip icon="repo">
                <code className="ui-mono">{push.repository}</code>
              </Chip>
              <Chip>
                <code className="ui-mono">{push.branch}</code>
              </Chip>
              <Chip>
                <code className="ui-mono">{shortCommit}</code>
              </Chip>
            </div>
            <div className="ui-push-command">
              <CopyText text={push.command} label={label} />
            </div>
            {push.subjects === null && push.files === null ? (
              <p className="ui-push-note">Changes could not be read.</p>
            ) : (
              <Disclosure summary={pushSummary(push)}>
                <div className="ui-push-changes">
                  {push.cut ? <p className="ui-push-note">List shortened.</p> : null}
                  {push.subjects === null ? (
                    <p className="ui-push-note">Commit list could not be read.</p>
                  ) : push.subjects.length > 0 ? (
                    <ul className="ui-push-subjects">
                      {push.subjects.map((subject, at) => (
                        // biome-ignore lint/suspicious/noArrayIndexKey: commit subjects may repeat
                        <li key={at}>{subject}</li>
                      ))}
                    </ul>
                  ) : null}
                  {push.files === null ? (
                    <p className="ui-push-note">Changed files could not be read.</p>
                  ) : push.files.length > 0 ? (
                    <ul className="ui-push-files">
                      {push.files.map((file) => (
                        <li key={file.path} className="ui-push-file">
                          <code className="ui-mono">{file.path}</code>
                          <span className="ui-push-diff">
                            {file.added === null || file.removed === null ? (
                              "binary"
                            ) : (
                              <>
                                <span className="ui-push-added">+{file.added}</span>{" "}
                                <span className="ui-push-removed">-{file.removed}</span>
                              </>
                            )}
                          </span>
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </div>
              </Disclosure>
            )}
          </div>
        );
      })}
    </div>
  );
}

function ListItem({
  item,
  quiet,
  age,
  action,
  controls,
  expand = false,
  showPushes = false,
}: {
  expand?: boolean;
  showPushes?: boolean;
  item: WaitingEntry;
  quiet: boolean;
  age: ReactNode;
  action: WaitingActionName;
  controls: WaitingControls | null;
}) {
  const state = controls?.stateOf(action, item.key) ?? null;
  const link = taskLink(item.url);
  const path = link?.kind === "path" ? link.value : proposalPath(item.reason);
  const reason = item.reason !== path ? item.reason : null;
  const answer = controls?.stateOf("answer", item.key);
  const button = controls?.canSnooze ? (
    <WaitingAction
      action={action}
      name={item.title}
      state={state}
      disabled={answer?.kind === "busy" || answer?.kind === "done"}
      onPress={() => controls.press(action, item)}
    />
  ) : null;
  const instructions = item.detail || reason;
  const explanation = reason ? <Clamp>{reason}</Clamp> : null;
  const pushes = showPushes && item.pushes?.length ? <PushList pushes={item.pushes} /> : null;
  return (
    <Row
      icon={KIND_ICONS[item.kind] ?? "unknown"}
      tone={quiet ? undefined : "attention"}
      title={item.title}
      href={!expand && link?.kind === "web" ? link.value : undefined}
      age={state?.kind === "done" ? null : age}
      action={expand ? null : button}
      meta={[
        <code key="key" className="ui-mono">
          {item.key}
        </code>,
        item.owner ? (
          <Chip key="owner" icon="user">
            {item.owner}
          </Chip>
        ) : null,
        item.kind === "task" ? pullStateChip(item.pullState) : null,
        link?.kind === "text" ? link.value : null,
        path && !expand ? <CopyText key={path} text={path} /> : null,
      ]}
      extra={
        expand ? null : (
          <>
            {explanation}
            {pushes}
            <ActionProblem state={state} />
          </>
        )
      }
      details={
        expand ? (
          <>
            {link?.kind === "web" ? (
              <a href={link.value} target="_blank" rel="noopener noreferrer">
                Open task
              </a>
            ) : null}
            {path ? <CopyText text={path} /> : null}
            {reason === instructions ? null : explanation}
            {pushes}
            <ConfirmationPanel
              item={item}
              instructions={instructions}
              controls={controls}
              notNow={button}
            />
          </>
        ) : null
      }
    />
  );
}

// A repeated key must not drop a row, and a row must keep its button when another one leaves.
const rowKeys = (keys: string[]): string[] =>
  keys.map((key, at) => `${key}:${keys.slice(0, at).filter((other) => other === key).length}`);

export function listItems(
  items: ListedItem[],
  now: number,
  controls: WaitingControls | null,
  expandConfirm = false,
  showPushes = false,
) {
  const keys = rowKeys(items.map(({ item }) => item.key));
  return items.map(({ item, onHold, group }, index) => (
    <ListItem
      key={keys[index]}
      item={item}
      quiet={onHold}
      age={
        instantMs(item.since) === null ? null : (
          <When at={item.since} now={now} format={waitingText} />
        )
      }
      expand={expandConfirm && group === "confirm"}
      showPushes={showPushes}
      action="snooze"
      controls={controls}
    />
  ));
}

export function SnoozedCard({
  items,
  now,
  controls,
}: {
  items: SnoozedEntry[];
  now: number;
  controls: WaitingControls | null;
}) {
  if (items.length === 0) return null;
  const keys = rowKeys(items.map(({ key }) => key));
  return (
    <Card title="Snoozed" icon="snooze" domain="tasks" count={items.length}>
      <Disclosure summary="Put off for now">
        <RowList>
          {items.map((item, index) => (
            <ListItem
              key={keys[index]}
              item={item}
              quiet
              showPushes
              age={
                <When
                  before="back "
                  at={item.until}
                  now={now}
                  format={futureText}
                  unknown="at an unknown time"
                />
              }
              action="unsnooze"
              controls={controls}
            />
          ))}
        </RowList>
      </Disclosure>
    </Card>
  );
}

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

function OnHoldCard({
  items,
  now,
  controls,
}: {
  items: ListedItem[];
  now: number;
  controls: WaitingControls | null;
}) {
  if (items.length === 0) return null;
  return (
    <Card title="On hold" icon="pause" domain="tasks" count={items.length}>
      <Disclosure summary="Parked for now">
        <RowList>{listItems(items, now, controls, false, true)}</RowList>
      </Disclosure>
    </Card>
  );
}

function GroupList({
  items,
  complete,
  now,
  controls,
  emptyNote,
}: {
  items: ListedItem[];
  complete: boolean;
  now: number;
  controls: WaitingControls | null;
  emptyNote?: ReactNode;
}) {
  if (items.length === 0) {
    if (emptyNote) return emptyNote;
    return complete ? (
      <EmptyState>Nothing waiting for you</EmptyState>
    ) : (
      <EmptyState tick={false}>None found in what could be read</EmptyState>
    );
  }
  return <RowList>{listItems(items, now, controls, true, true)}</RowList>;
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
            icon="pause"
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
      icon="bell"
      tone={total.count > 0 ? "attention" : undefined}
      unknownHint={unknownHint}
    />
  );
}

const GROUP_LOOKS: Record<WaitingGroupKey, readonly [IconName, Domain]> = {
  prs: ["pull", "prs"],
  decisions: ["hand", "tasks"],
  actions: ["task", "tasks"],
  confirm: ["check", "tasks"],
};

function BotUpdatesRow({
  items,
  now,
  controls,
}: {
  items: ListedItem[];
  now: number;
  controls: WaitingControls | null;
}) {
  const [open, setOpen] = useState(false);
  return (
    <RowList>
      <Row
        key="bot-prs"
        icon="pull"
        title={botUpdatesSummary(items)}
        open={open}
        onToggle={setOpen}
        details={<RowList>{listItems(items, now, controls, false, true)}</RowList>}
      />
    </RowList>
  );
}

function ListView({
  list,
  work,
  localNow,
  controls,
  refresh,
}: {
  list: WaitingList;
  work: PollState<WorkResponse>;
  localNow: number;
  controls: WaitingControls | null;
  refresh: WaitingRefresh | null;
}) {
  useReportFreshness(POLL_MS, work);
  const part = work.data?.work;
  const groups = listGroups(list);
  const prsGroup = groups.find((group) => group.key === "prs");
  const { regular: regularPrs, bot: botPrs } = partitionBotPulls(prsGroup?.items ?? []);
  const now = nowOf(work, localNow);
  return (
    <>
      <Banner errors={[work]} localNow={localNow} />
      <PageHeader
        title="Todo"
        icon="todo"
        domain="tasks"
        summary={listSummary(list)}
        action={refresh ? <RefreshAction state={refresh.state} onPress={refresh.press} /> : null}
        stats={
          <>
            <WaitingStat total={list.total} unknownHint="Sources unreadable" />
            {groups.map(({ key, title, tally }) => (
              <Stat
                key={key}
                icon={GROUP_LOOKS[key][0]}
                domain={GROUP_LOOKS[key][1]}
                value={knownText(tally)}
                label={title}
              />
            ))}
          </>
        }
      />
      {controls &&
        [...controls.notices].map(([key, notice]) => (
          <div key={key} className="ui-note" data-tone="warn">
            <strong>{notice}</strong>{" "}
            <button
              type="button"
              className="ui-action"
              aria-label={`Dismiss: ${notice}`}
              onClick={() => controls.dismiss(key)}
            >
              Dismiss
            </button>
          </div>
        ))}
      <ActionProblem state={refresh?.state ?? null} />
      {part?.ok && (part.stale || part.warnings.length > 0) ? (
        <Part part={part} now={now}>
          {() => null}
        </Part>
      ) : null}
      <ListGap list={list} />
      <CardGrid>
        {groups.map((group) => {
          const isPrs = group.key === "prs";
          const items = isPrs ? regularPrs : group.items;
          const tally =
            isPrs && botPrs.length > 0
              ? isUnknown(group.tally)
                ? group.tally
                : {
                    count: Math.max(0, group.tally.count - botPrs.length),
                    complete: group.tally.complete,
                  }
              : group.tally;
          const emptyNote =
            isPrs && botPrs.length > 0 ? (
              <EmptyState tick={false} icon="pull">
                {tally.complete
                  ? "Only bot updates waiting below"
                  : "Only bot updates in what could be read below"}
              </EmptyState>
            ) : undefined;
          return (
            <Card
              key={group.key}
              title={group.title}
              icon={GROUP_LOOKS[group.key][0]}
              domain={GROUP_LOOKS[group.key][1]}
              count={knownText(tally)}
            >
              <GroupList
                items={items}
                complete={tally.complete}
                now={now}
                controls={controls}
                emptyNote={emptyNote}
              />
            </Card>
          );
        })}
        {botPrs.length > 0 ? <BotUpdatesRow items={botPrs} now={now} controls={controls} /> : null}
        <OnHoldCard items={list.onHold} now={now} controls={controls} />
        <SnoozedCard items={list.snoozed ?? []} now={now} controls={controls} />
      </CardGrid>
    </>
  );
}

type TodoProps = {
  pulls: PollState<PullsResponse>;
  work: PollState<WorkResponse>;
  localNow: number;
};

export function TodoView({
  controls,
  refresh,
  ...props
}: TodoProps & { controls: WaitingControls | null; refresh: WaitingRefresh | null }) {
  const list = selectList(props.work.data);
  return list ? (
    <ListView
      list={list}
      work={props.work}
      localNow={props.localNow}
      controls={controls}
      refresh={refresh}
    />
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
        icon="todo"
        domain="tasks"
        summary={todoSummary(todo, loading)}
        stats={
          <>
            <WaitingStat
              total={todo.total}
              unknownHint={loading ? "Still loading" : "Sources unreadable"}
            />
            <Stat icon="pull" domain="prs" value={knownText(todo.pulls)} label="Pull requests" />
            {todo.tasks.status === "unconfigured" ? null : (
              <Stat icon="task" value={knownText(todo.tasks)} label="Decisions and tasks" />
            )}
          </>
        }
      />
      <CardGrid>
        <Card
          title="Pull requests for you"
          icon="pull"
          domain="prs"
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
          icon="task"
          domain="tasks"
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
