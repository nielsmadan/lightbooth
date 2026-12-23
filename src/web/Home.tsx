import type { ReactNode } from "react";
import type {
  ClockResponse,
  FleetResponse,
  Open,
  Phase,
  PullsResponse,
  Sourced,
  UsageResponse,
  WorkResponse,
} from "../shared/api";
import { type Client, describeError } from "./api";
import {
  blockedTasks,
  type ClockSummary,
  clockSummary,
  fullestQuota,
  homeSummary,
  oldestWaiting,
  type PullCounts,
  pullCounts,
  type SessionCounts,
  sessionCounts,
} from "./homeData";
import { Part } from "./Part";
import { nowOf, useReportFreshness } from "./shell";
import { PullItem, TaskItem, TaskSource } from "./TodoView";
import { ago, unixIso, until } from "./time";
import { knownText, selectTodo, type Tally, type Todo, tallyText } from "./todo";
import {
  Card,
  CardGrid,
  EmptyState,
  PageHeader,
  Pill,
  Row,
  RowList,
  SourceError,
  Stat,
  StatGroup,
  type Tone,
  Unknown,
} from "./ui";
import { type PollState, usePoll } from "./usePoll";

const HOME_MS = 30_000;

const compact = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 });

const age = (seconds: number | null, now: number): ReactNode =>
  seconds === null ? <Unknown hint="Time not known" /> : ago(unixIso(seconds), now);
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
  if (data === null && !error) return <EmptyState tick={false}>Loading…</EmptyState>;
  return (
    <>
      {error ? (
        <SourceError
          source="Lightbooth"
          command={path}
          message={describeError(error)}
          since={
            receivedAt === null ? undefined : ago(new Date(receivedAt).toISOString(), localNow)
          }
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
    <EmptyState tick={false}>
      Pull requests not fully read: {unread.map(({ repo }) => repo).join(", ")}
    </EmptyState>
  );
}

function WaitingBody({ todo }: { todo: Todo }) {
  const { total, tasks } = todo;
  if (total.count > 0) {
    return tasks.onHold.length === total.count ? (
      <EmptyState tick={false}>Everything waiting for you is on hold</EmptyState>
    ) : null;
  }
  return total.complete ? <EmptyState>Nothing waiting for you</EmptyState> : null;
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
  const footer = [
    todo.total.count > items.length && items.length > 0
      ? `Oldest ${items.length} of ${tallyText(todo.total)}`
      : null,
    held > 0 ? `${held} on hold` : null,
  ].filter((text) => text !== null);
  return (
    <Card
      title="Waiting for you"
      span={7}
      attention={todo.total.count > 0}
      action={{ href: "#todo", label: "Open Todo" }}
      footer={footer.length > 0 ? footer.join(" · ") : null}
    >
      {pending(pulls) && pending(work) ? (
        <EmptyState tick={false}>Loading…</EmptyState>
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
          <WaitingBody todo={todo} />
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
    </Card>
  );
}

const PHASES: Record<string, { word: string; tone: Tone }> = {
  working: { word: "Working", tone: "ok" },
  idle: { word: "Idle", tone: "neutral" },
  permission: { word: "Needs permission", tone: "warn" },
  compacting: { word: "Compacting", tone: "info" },
  unknown: { word: "Unknown", tone: "neutral" },
};

function PhasePill({ phase }: { phase: Open<Phase> }) {
  const { word, tone } = PHASES[phase] ?? { word: phase, tone: "neutral" as const };
  return <Pill tone={tone}>{word}</Pill>;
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
    <Card title="Fleet" span={5} action={{ href: "#fleet", label: "Open Fleet" }}>
      <Polled poll={poll} path="/api/fleet" localNow={localNow}>
        {(data) => (
          <>
            <Notices parts={[data.stewards, data.otherSessions]} now={now} />
            <StatGroup>
              <Stat value={knownText(sessions.working)} label="Working" />
              <Stat value={knownText(sessions.idle)} label="Idle" />
              <Stat value={knownText(sessions.notRunning)} label="Not running" />
              {sessions.other.count > 0 ? (
                <Stat value={knownText(sessions.other)} label="Other" />
              ) : null}
            </StatGroup>
            {sessions.recent.length > 0 ? (
              <RowList>
                {sessions.recent.map(({ name, session }) => (
                  <Row
                    key={session.id}
                    title={name}
                    pill={<PhasePill phase={session.phase} />}
                    age={ago(session.observedAt, now)}
                    meta={[session.harness, session.repo]}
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
    <Card title="Clock" span={4} action={{ href: "#clock", label: "Open Clock" }}>
      <Polled poll={poll} path="/api/clock" localNow={localNow}>
        {(data) => (
          <>
            <Notices parts={[data.health, data.pause]} now={now} />
            <RowList>
              <Row
                title="Health"
                pill={
                  healthy === null ? (
                    <Unknown hint="Clock health not known" />
                  ) : (
                    <Pill tone={healthy ? "ok" : "bad"}>{healthy ? "Healthy" : "Unhealthy"}</Pill>
                  )
                }
              />
              {clock.held ? <Row title="Starts" pill={<Pill tone="warn">Held</Pill>} /> : null}
              <Row title="Last tick" age={age(clock.lastTick, now)} />
              {data.health.ok ? (
                <Row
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
    <Card title="Pull requests" span={4} action={{ href: "#prs", label: "Open PRs" }}>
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
              <Stat value={knownText(counts.merged)} label="Merged in 24 h" />
            </StatGroup>
          </>
        )}
      </Polled>
    </Card>
  );
}

function UsageBody({ usage, now }: { usage: UsageResponse; now: number }) {
  if (usage.paused) {
    return (
      <RowList>
        <Row title="Usage tracking" pill={<Pill>Paused</Pill>} />
      </RowList>
    );
  }
  const { totals, quotas } = usage;
  const quota = quotas.ok ? fullestQuota(quotas.data) : null;
  return (
    <>
      <Notices parts={[totals, quotas]} now={now} />
      <StatGroup>
        <Stat
          value={totals.ok ? compact.format(totals.data.tokens) : null}
          label={totals.ok ? `Tokens in ${totals.data.days} days` : "Tokens"}
        />
        <Stat
          value={quota ? `${Math.round(quota.usedPercent)}%` : null}
          label={
            quota
              ? `${quota.harness} ${quota.window} quota, resets ${until(quota.resetsAt, now)}`
              : "Fullest quota"
          }
        />
      </StatGroup>
    </>
  );
}

export function HomeView({
  client,
  localNow,
  pulls,
  work,
  usage,
}: {
  client: Client;
  localNow: number;
  pulls: PollState<PullsResponse>;
  work: PollState<WorkResponse>;
  usage: PollState<UsageResponse>;
}) {
  const fleet = usePoll(client.fleet, HOME_MS);
  const clock = usePoll(client.clock, HOME_MS);
  useReportFreshness(HOME_MS, pulls, work, fleet, clock);
  const todo = selectTodo(pulls.data, work.data);
  const sessions = sessionCounts(fleet.data);
  const clockState = clockSummary(clock.data);
  const pullsNow = nowOf(pulls, localNow);
  const counts = pullCounts(pulls.data?.pulls ?? null, pullsNow);
  const total = knownText(sessions.total);
  const loading = [pulls, work, fleet, clock].some(pending);
  return (
    <>
      <PageHeader
        title="Home"
        summary={loading ? "Loading…" : homeSummary(todo.total, sessions.working, clockState)}
        stats={
          <>
            <Stat
              href="#todo"
              value={knownText(todo.total)}
              label="Waiting for you"
              tone={todo.total.count > 0 ? "attention" : undefined}
            />
            <Stat
              href="#fleet"
              value={knownText(sessions.working)}
              label={total === null ? "Sessions working" : `of ${total} sessions working`}
            />
            <Stat
              href="#status"
              value={knownText(blockedTasks(work.data?.work ?? null))}
              label="Blocked tasks"
            />
            <Stat href="#prs" value={knownText(counts.open)} label="Open PRs" />
          </>
        }
      />
      <CardGrid>
        <WaitingCard pulls={pulls} work={work} todo={todo} localNow={localNow} />
        <FleetCard
          poll={fleet}
          sessions={sessions}
          now={nowOf(fleet, localNow)}
          localNow={localNow}
        />
        <ClockCard
          poll={clock}
          clock={clockState}
          now={nowOf(clock, localNow)}
          localNow={localNow}
        />
        <PullsCard
          poll={pulls}
          yours={todo.pulls}
          counts={counts}
          now={pullsNow}
          localNow={localNow}
        />
        <Card title="Usage" span={4} action={{ href: "#usage", label: "Open Usage" }}>
          <Polled poll={usage} path="/api/usage" localNow={localNow}>
            {(data) => <UsageBody usage={data} now={nowOf(usage, localNow)} />}
          </Polled>
        </Card>
      </CardGrid>
    </>
  );
}
