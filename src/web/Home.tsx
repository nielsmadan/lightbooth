import type { ReactNode } from "react";
import type {
  ClockResponse,
  FleetResponse,
  LimitsResponse,
  PullsResponse,
  Sourced,
  StandardsResponse,
  UsageResponse,
  WorkResponse,
} from "../shared/api";
import { compact, costText, sharePercent } from "./amounts";
import { type Client, describeError } from "./api";
import {
  blockedTasks,
  type ClockSummary,
  clockSummary,
  homeSummary,
  oldestListed,
  oldestWaiting,
  type PullCounts,
  pullCounts,
  type SessionCounts,
  sessionCounts,
} from "./homeData";
import { LimitsSummary, WeeklyPace } from "./Limits";
import { Part } from "./Part";
import { PhasePill, passRail, phaseRail } from "./pills";
import { SessionName } from "./SessionName";
import { StandardsHomeSummary } from "./Standards";
import { nowOf, useReportFreshness } from "./shell";
import { ListGap, listItems, PullItem, TaskItem, TaskSource } from "./TodoView";
import { dayText, unixMs } from "./time";
import {
  knownText,
  listTally,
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
  EmptyState,
  PageHeader,
  Pill,
  Row,
  RowList,
  SourceError,
  Stat,
  StatGroup,
  Unknown,
} from "./ui";
import { hasFigures, latestDay, periodUsage } from "./usageReport";
import { type PollState, usePoll } from "./usePoll";
import { When } from "./When";
import type { WaitingControls } from "./waitingControls";

const HOME_MS = 30_000;

const age = (seconds: number | null, now: number) => (
  <When at={unixMs(seconds)} now={now} unknown={<Unknown hint="Time not known" />} />
);
const pending = ({ data, error }: PollState<unknown>) => data === null && error === null;
const needsNotice = (part: Sourced<unknown>) =>
  !part.ok || part.stale !== null || part.warnings.length > 0;

function Polled<T>({
  poll,
  path,
  localNow,
  children,
}: {
  poll: PollState<T>;
  path: string;
  localNow: number;
  children: (data: T) => ReactNode;
}) {
  const { data, error, receivedAt } = poll;
  if (data === null && !error)
    return (
      <EmptyState tick={false} icon="running">
        Loading…
      </EmptyState>
    );
  return (
    <>
      {error ? (
        <SourceError
          source="Lightbooth"
          command={path}
          message={describeError(error)}
          since={receivedAt === null ? undefined : { at: receivedAt, now: localNow }}
        />
      ) : null}
      {data === null ? null : children(data)}
    </>
  );
}

const distinctWarnings = (parts: Sourced<unknown>[]): Sourced<unknown>[] =>
  parts.map((part, index) => {
    const shown = new Set(parts.slice(0, index).flatMap(({ warnings }) => warnings));
    return { ...part, warnings: part.warnings.filter((warning) => !shown.has(warning)) };
  });

function Notices({ parts, now }: { parts: Sourced<unknown>[]; now: number }) {
  return distinctWarnings(parts)
    .filter(needsNotice)
    .map((part, index) => (
      // biome-ignore lint/suspicious/noArrayIndexKey: the parts of a card are positional
      <Part key={index} part={part} now={now}>
        {() => null}
      </Part>
    ));
}

function UnreadRepos({ pulls }: { pulls: PullsResponse["pulls"] }) {
  if (!pulls.ok) return null;
  const unread = pulls.data.repos.filter((repo) => repo.readAt === null || !repo.complete);
  if (unread.length === 0) return null;
  return (
    <EmptyState tick={false} icon="alert">
      Pull requests not fully read: {unread.map(({ repo }) => repo).join(", ")}
    </EmptyState>
  );
}

function WaitingBody({ total, shown, held }: { total: Tally; shown: number; held: number }) {
  if (shown > 0) return null;
  if (total.count > 0 && held === total.count) {
    return (
      <EmptyState tick={false} icon="pause">
        Everything waiting for you is on hold
      </EmptyState>
    );
  }
  return total.count === 0 && total.complete ? (
    <EmptyState>Nothing waiting for you</EmptyState>
  ) : null;
}

function WaitingFrame({
  total,
  shown,
  held,
  children,
}: {
  total: Tally;
  shown: number;
  held: number;
  children: ReactNode;
}) {
  const footer = [
    total.count > shown && shown > 0 ? `Oldest ${shown} of ${tallyText(total)}` : null,
    held > 0 ? `${held} on hold` : null,
  ].filter((text) => text !== null);
  return (
    <Card
      title="Waiting for you"
      icon="bell"
      domain="tasks"
      span={7}
      attention={total.count > 0}
      action={{ href: "#todo", label: "Open Todo" }}
      footer={footer.length > 0 ? footer.join(" · ") : null}
    >
      {children}
    </Card>
  );
}

function ListedCard({
  list,
  work,
  localNow,
  controls,
}: {
  list: WaitingList;
  work: PollState<WorkResponse>;
  localNow: number;
  controls: WaitingControls | null;
}) {
  const items = oldestListed(list);
  const held = list.onHoldCount ?? 0;
  return (
    <WaitingFrame total={list.total} shown={items.length} held={held}>
      <Polled poll={work} path="/api/work" localNow={localNow}>
        {(data) => <Notices parts={[data.work]} now={nowOf(work, localNow)} />}
      </Polled>
      <ListGap list={list} />
      <WaitingBody total={list.total} shown={items.length} held={held} />
      {items.length > 0 ? (
        <RowList>{listItems(items, nowOf(work, localNow), controls)}</RowList>
      ) : null}
    </WaitingFrame>
  );
}

function WaitingCard({
  pulls,
  work,
  todo,
  localNow,
}: {
  pulls: PollState<PullsResponse>;
  work: PollState<WorkResponse>;
  todo: Todo;
  localNow: number;
}) {
  const items = oldestWaiting(todo);
  const held = todo.tasks.onHold.length;
  return (
    <WaitingFrame total={todo.total} shown={items.length} held={held}>
      {pending(pulls) && pending(work) ? (
        <EmptyState tick={false} icon="running">
          Loading…
        </EmptyState>
      ) : (
        <>
          <Polled poll={pulls} path="/api/pulls" localNow={localNow}>
            {(data) => (
              <>
                <Notices parts={[data.pulls]} now={nowOf(pulls, localNow)} />
                <UnreadRepos pulls={data.pulls} />
              </>
            )}
          </Polled>
          <Polled poll={work} path="/api/work" localNow={localNow}>
            {(data) => (
              <>
                <Notices parts={[data.work]} now={nowOf(work, localNow)} />
                {data.work.ok ? <TaskSource tasks={todo.tasks} /> : null}
              </>
            )}
          </Polled>
          <WaitingBody total={todo.total} shown={items.length} held={held} />
          {items.length > 0 ? (
            <RowList>
              {items.map((item, index) =>
                item.kind === "pull" ? (
                  <PullItem
                    key={`${item.row.repo}#${item.row.pull.number}`}
                    row={item.row}
                    now={nowOf(pulls, localNow)}
                  />
                ) : (
                  // biome-ignore lint/suspicious/noArrayIndexKey: task display keys are not unique
                  <TaskItem key={index} item={item.item} now={nowOf(work, localNow)} />
                ),
              )}
            </RowList>
          ) : null}
        </>
      )}
    </WaitingFrame>
  );
}

function FleetCard({
  poll,
  sessions,
  now,
  localNow,
}: {
  poll: PollState<FleetResponse>;
  sessions: SessionCounts;
  now: number;
  localNow: number;
}) {
  return (
    <Card
      title="Fleet"
      icon="fleet"
      domain="fleet"
      action={{ href: "#fleet", label: "Open Fleet" }}
    >
      <Polled poll={poll} path="/api/fleet" localNow={localNow}>
        {(data) => (
          <>
            <Notices parts={[data.stewards, data.otherSessions]} now={now} />
            <StatGroup>
              <Stat
                value={knownText(sessions.working)}
                label="Working"
                tone={sessions.working.count > 0 ? "ok" : undefined}
              />
              <Stat value={knownText(sessions.idle)} label="Idle" />
              <Stat value={knownText(sessions.notRunning)} label="Not running" />
              {sessions.other.count > 0 ? (
                <Stat value={knownText(sessions.other)} label="Other" />
              ) : null}
            </StatGroup>
            {sessions.recent.length > 0 ? (
              <RowList>
                {sessions.recent.map(({ name, untitledStart, meta, session }) => (
                  <Row
                    key={session.id}
                    icon="session"
                    tone={phaseRail(session.phase)}
                    title={<SessionName name={name} startedAt={untitledStart} now={now} />}
                    pill={<PhasePill phase={session.phase} />}
                    age={<When at={session.observedAt} now={now} />}
                    meta={meta}
                  />
                ))}
              </RowList>
            ) : null}
          </>
        )}
      </Polled>
    </Card>
  );
}

function ClockCard({
  poll,
  clock,
  now,
  localNow,
}: {
  poll: PollState<ClockResponse>;
  clock: ClockSummary;
  now: number;
  localNow: number;
}) {
  const { healthy, failure } = clock;
  return (
    <Card
      title="Clock"
      icon="clock"
      domain="clock"
      span={7}
      action={{ href: "#clock", label: "Open Clock" }}
    >
      <Polled poll={poll} path="/api/clock" localNow={localNow}>
        {(data) => (
          <>
            <Notices parts={[data.health, data.pause]} now={now} />
            <RowList>
              <Row
                icon="health"
                tone={healthy === null ? undefined : passRail(healthy)}
                title="Health"
                pill={
                  healthy === null ? (
                    <Unknown hint="Clock health not known" />
                  ) : (
                    <Pill tone={healthy ? "ok" : "bad"}>{healthy ? "Healthy" : "Unhealthy"}</Pill>
                  )
                }
              />
              {clock.held ? (
                <Row
                  icon="play"
                  tone="warn"
                  title="Starts"
                  pill={
                    <Pill tone="warn" icon="pause">
                      Held
                    </Pill>
                  }
                />
              ) : null}
              <Row icon="timer" title="Last tick" age={age(clock.lastTick, now)} />
              {data.health.ok ? (
                <Row
                  icon={failure ? "alert" : "tick"}
                  title="Latest failure"
                  age={failure ? age(failure.at, now) : "None"}
                  meta={failure ? [failure.job] : []}
                  details={failure ? <pre className="ui-output">{failure.message}</pre> : null}
                />
              ) : null}
            </RowList>
          </>
        )}
      </Polled>
    </Card>
  );
}

function PullsCard({
  poll,
  yours,
  counts,
  now,
  localNow,
}: {
  poll: PollState<PullsResponse>;
  yours: Tally;
  counts: PullCounts;
  now: number;
  localNow: number;
}) {
  return (
    <Card
      title="Pull requests"
      icon="pull"
      domain="prs"
      action={{ href: "#prs", label: "Open PRs" }}
    >
      <Polled poll={poll} path="/api/pulls" localNow={localNow}>
        {(data) => (
          <>
            <Notices parts={[data.pulls]} now={now} />
            <UnreadRepos pulls={data.pulls} />
            <StatGroup>
              <Stat
                value={knownText(yours)}
                label="Waiting for you"
                tone={yours.count > 0 ? "attention" : undefined}
              />
              <Stat value={knownText(counts.others)} label="Waiting on others" />
              <Stat
                value={knownText(counts.merged)}
                label="Merged in 24 h"
                tone={counts.merged.count > 0 ? "ok" : undefined}
              />
            </StatGroup>
          </>
        )}
      </Polled>
    </Card>
  );
}

function tokenFooter(usage: UsageResponse | null): string | null {
  if (usage === null || usage.off) return null;
  const { report } = usage;
  if (!report.ok) return "Token report unavailable";
  const { status } = report.data;
  if (status === "paused" || status === "unconfigured") return null;
  const day = latestDay(report.data);
  if (day === null || !hasFigures(report.data)) return "Token report unavailable";
  const { countedDays, tokens, cost, hasGroups, implementation, agents, coverage } = periodUsage(
    report.data,
    1,
  );
  const when = status === "ok" && !report.stale ? "Yesterday" : dayText(day);
  if (countedDays === 0) return `${when}: no token figures`;
  const top = agents.find(({ name }) => name !== null);
  const main =
    cost.amount !== null && hasGroups && implementation.costShare !== null
      ? `${when}: ${sharePercent(implementation.costShare)} on implementation · ${costText(cost.amount, cost.partial)}`
      : `${when}: ${compact(tokens)} tokens${top ? `, top agent ${top.name}` : ""}`;
  return [
    main,
    coverage.some(({ complete }) => !complete) ? "partly counted" : null,
    report.stale ? "may be out of date" : null,
  ]
    .filter((text) => text !== null)
    .join(" · ");
}

export function HomeView({
  client,
  localNow,
  pulls,
  work,
  usage,
  limits,
  standards,
  controls,
}: {
  client: Client;
  localNow: number;
  pulls: PollState<PullsResponse>;
  work: PollState<WorkResponse>;
  usage: PollState<UsageResponse>;
  limits: PollState<LimitsResponse>;
  standards: PollState<StandardsResponse>;
  controls: WaitingControls | null;
}) {
  const fleet = usePoll(client.fleet, HOME_MS);
  const clock = usePoll(client.clock, HOME_MS);
  useReportFreshness(HOME_MS, pulls, work, fleet, clock);
  const todo = selectTodo(pulls.data, work.data);
  const list = selectList(work.data);
  const waiting = (list ?? todo).total;
  const sessions = sessionCounts(fleet.data);
  const clockState = clockSummary(clock.data);
  const pullsNow = nowOf(pulls, localNow);
  const counts = pullCounts(pulls.data?.pulls ?? null, pullsNow);
  const total = knownText(sessions.total);
  const blocked = blockedTasks(work.data?.work ?? null);
  const loading = [pulls, work, fleet, clock].some(pending);
  return (
    <>
      <PageHeader
        title="Home"
        icon="home"
        summary={
          loading ? (
            <span className="ui-invisible">
              Nothing waits for you · 0 sessions working · clock healthy
            </span>
          ) : (
            homeSummary(waiting, sessions.working, clockState)
          )
        }
        stats={
          <>
            <Stat
              icon="bell"
              domain="tasks"
              href="#todo"
              value={knownText(waiting)}
              label="Waiting for you"
              tone={waiting.count > 0 ? "attention" : undefined}
            />
            <Stat
              icon="fleet"
              domain="fleet"
              tone={sessions.working.count > 0 ? "ok" : undefined}
              href="#fleet"
              value={knownText(sessions.working)}
              label={total === null ? "Sessions working" : `of ${total} sessions working`}
            />
            <Stat
              icon="pause"
              domain="tasks"
              tone={blocked.count > 0 ? "warn" : undefined}
              href="#status"
              value={knownText(blocked)}
              label="Blocked tasks"
            />
            <Stat
              icon="pull"
              domain="prs"
              href="#prs"
              value={knownText(counts.open)}
              label="Open PRs"
            />
          </>
        }
      />
      <CardGrid aside>
        {list ? (
          <ListedCard list={list} work={work} localNow={localNow} controls={controls} />
        ) : (
          <WaitingCard pulls={pulls} work={work} todo={todo} localNow={localNow} />
        )}
        <CardColumn span={5}>
          <FleetCard
            poll={fleet}
            sessions={sessions}
            now={nowOf(fleet, localNow)}
            localNow={localNow}
          />
          <Card
            title="Subscriptions"
            icon="usage"
            domain="usage"
            action={{ href: "#usage", label: "Open Usage" }}
            footer={tokenFooter(usage.data)}
          >
            <Polled poll={limits} path="/api/limits" localNow={localNow}>
              {(data) => <LimitsSummary limits={data} now={nowOf(limits, localNow)} />}
            </Polled>
            <WeeklyPace work={work.data} now={nowOf(work, localNow)} />
          </Card>
          <PullsCard
            poll={pulls}
            yours={list ? listTally(list, "prs") : todo.pulls}
            counts={counts}
            now={pullsNow}
            localNow={localNow}
          />
          {standards.data?.off ? null : (
            <Card
              title="Standards"
              icon="standards"
              domain="standards"
              action={{ href: "#standards", label: "Open Standards" }}
            >
              <Polled poll={standards} path="/api/standards" localNow={localNow}>
                {(data) => (
                  <StandardsHomeSummary standards={data} now={nowOf(standards, localNow)} />
                )}
              </Polled>
            </Card>
          )}
        </CardColumn>
        <ClockCard
          poll={clock}
          clock={clockState}
          now={nowOf(clock, localNow)}
          localNow={localNow}
        />
      </CardGrid>
    </>
  );
}
