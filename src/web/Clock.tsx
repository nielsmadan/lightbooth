import { Fragment, type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import type {
  ClockAgent,
  ClockJob,
  ClockLogEntry,
  ClockLogPage,
  ClockResponse,
  ClockSelfCheck,
  ClockTrace,
  ClockTrigger,
  LeftoverFinding,
  LeftoverSessions,
  StartCheck,
} from "../shared/api";
import { type ClockHold, type ClockRun, groupRuns, pauseHolds } from "../shared/clock";
import { type Client, describeError } from "./api";
import { CheckList } from "./CheckList";
import {
  awaitFresh,
  firstPageArrived,
  type LoadedLog,
  nextCursor,
  olderPageLoaded,
  type PageNote,
  restartsOn,
  startLog,
} from "./clockLog";
import { MessageText } from "./MessageText";
import { Part, Warnings } from "./Part";
import {
  OutcomePill,
  outcomeRail,
  PassPill,
  PhasePill,
  passRail,
  phaseRail,
  plural,
  type RailTone,
  sentence,
} from "./pills";
import { Banner, Loading, nowOf, useReportFreshness } from "./shell";
import { duration, logText, unixMs } from "./time";
import {
  Card,
  CardColumn,
  CardGrid,
  Chip,
  EmptyState,
  Facts,
  Icon,
  PageHeader,
  Pill,
  Row,
  RowList,
  SourceError,
  Stat,
  Subsection,
} from "./ui";
import { usePoll } from "./usePoll";
import { When } from "./When";

const CLOCK_MS = 30_000;

const logged = (seconds: number | null, now: number, before?: string) => (
  <When before={before} at={unixMs(seconds)} now={now} format={logText} />
);
const age = (seconds: number | null, now: number, before?: string) => (
  <When before={before} at={unixMs(seconds)} now={now} unknown="never" />
);

function Slots({ slots, now }: { slots: number[]; now: number }) {
  if (slots.length === 0) return <>none</>;
  const newest = Math.max(...slots);
  return (
    <>
      {slots.length}, newest {age(newest, now)}
    </>
  );
}

function JobRow({ job, now }: { job: ClockJob; now: number }) {
  return (
    <Row
      icon="timer"
      tone={passRail(job.healthy)}
      title={job.name}
      pill={<PassPill ok={job.healthy} words={["Healthy", "Unhealthy"]} />}
      age={job.lastRunAt === null ? "never run" : age(job.lastRunAt, now, "ran ")}
      meta={[
        <Chip key="success" icon="check">
          {age(job.lastSuccessAt, now, "last success ")}
        </Chip>,
      ]}
      extra={job.reason}
      open={!job.healthy}
      details={
        <Facts
          items={[
            [
              "Last error",
              job.lastError ? (
                <Fragment key="error">
                  {job.lastError.message}, {age(job.lastError.at, now)}
                </Fragment>
              ) : (
                "none"
              ),
            ],
            ["Launchd exit", job.launchdLastExit],
            ["Failed (24 h)", job.failedRuns === null ? null : job.failedRuns.length],
            ["Missed slots", <Slots key="missed" slots={job.missedSlots} now={now} />],
            [
              "History gaps",
              job.unobservedSlots === null ? null : (
                <Slots key="gaps" slots={job.unobservedSlots} now={now} />
              ),
            ],
          ]}
        />
      }
    />
  );
}

function Jobs({ jobs, now }: { jobs: ClockJob[]; now: number }) {
  if (jobs.length === 0) return <EmptyState tick={false}>No jobs.</EmptyState>;
  return (
    <CheckList items={jobs} passes={({ healthy }) => healthy} word="healthy">
      {(job) => <JobRow key={job.name} job={job} now={now} />}
    </CheckList>
  );
}

function SelfChecks({ selfcheck }: { selfcheck: ClockSelfCheck }) {
  if (selfcheck.checks.length === 0) {
    return <EmptyState tick={false}>No self-checks.</EmptyState>;
  }
  return (
    <CheckList items={selfcheck.checks} passes={({ pass }) => pass} word="passed">
      {(check) => (
        <Row
          key={check.name}
          icon="shield"
          tone={passRail(check.pass)}
          title={check.name}
          pill={<PassPill ok={check.pass} words={["Passed", "Failed"]} />}
          extra={check.message}
        />
      )}
    </CheckList>
  );
}

const REASONS: Partial<Record<string, string>> = {
  duplicate: "another launch holds the live binding",
  unbound: "no binding, or the binding failed",
  ended: "the native process exited, another is still live",
};

const issueText = (code: string) => code.replaceAll("_", " ");

function Finding({ finding, now }: { finding: LeftoverFinding; now: number }) {
  return (
    <Row
      icon="ghost"
      tone="bad"
      title={finding.agent}
      pill={<Pill tone="bad">{sentence(finding.reason)}</Pill>}
      meta={[finding.harness, REASONS[finding.reason]]}
      extra={
        <Facts
          items={[
            ["Launch", finding.launchId],
            ["Session", finding.sessionId],
            [
              "Processes",
              finding.processes.map((process, index) => (
                <Fragment key={process.pid}>
                  {index > 0 ? ", " : ""}
                  {age(process.startedAt, now, `pid ${process.pid} started `)}
                </Fragment>
              )),
            ],
          ]}
        />
      }
    />
  );
}

function CoverageGap({ children }: { children: ReactNode }) {
  return (
    <p className="ui-empty ui-warn-text">
      <Icon name="alert" size={18} />
      <span>Coverage gap: {children}</span>
    </p>
  );
}

const fullyCovered = ({
  status,
  issues,
  unreadableFindings,
}: Extract<LeftoverSessions, { state: "reported" }>) =>
  status === "ok" && issues.length === 0 && unreadableFindings === 0;

function Leftovers({ leftovers, now }: { leftovers: LeftoverSessions | undefined; now: number }) {
  if (leftovers === undefined) {
    return <EmptyState tick={false}>Not reported by this Lightbooth server.</EmptyState>;
  }
  if (leftovers.state === "absent") {
    return <EmptyState tick={false}>Not reported by this slimemold version.</EmptyState>;
  }
  if (leftovers.state === "unreadable") {
    return <CoverageGap>the leftover-session report could not be read.</CoverageGap>;
  }
  const gaps = [
    ...leftovers.issues.map(issueText),
    ...(leftovers.unreadableFindings > 0
      ? [`${leftovers.unreadableFindings} findings unreadable`]
      : []),
  ];
  const clear = fullyCovered(leftovers);
  return (
    <>
      {clear ? null : (
        <CoverageGap>
          {`inventory ${leftovers.status}${gaps.length > 0 ? ` (${gaps.join(", ")})` : ""}`}
        </CoverageGap>
      )}
      {leftovers.findings.length > 0 ? (
        <RowList>
          {leftovers.findings.map((finding) => (
            <Finding key={finding.id} finding={finding} now={now} />
          ))}
        </RowList>
      ) : (
        <EmptyState tick={clear}>
          {clear ? "No leftovers observed." : "No verified leftovers, but coverage is incomplete."}
        </EmptyState>
      )}
    </>
  );
}

const linkText = (ids: string[] | null) =>
  ids === null ? "unavailable" : ids.length === 0 ? "none" : ids.join(", ");

const ACTION_EXTRAS = [
  ["Job", "job"],
  ["Exit", "exit"],
  ["Decision", "decision"],
  ["Session", "sessionId"],
  ["Bellhop message", "bellhopMessageId"],
  ["Message", "message"],
  ["Cause", "cause"],
  ["Detail", "detail"],
] as const satisfies readonly (readonly [string, keyof ClockLogEntry])[];

function TraceAction({ entry, now }: { entry: ClockLogEntry; now: number }) {
  const extras = ACTION_EXTRAS.filter(([, key]) => entry[key] !== null);
  return (
    <Row
      icon="wake"
      tone={outcomeRail(entry.outcomeClass)}
      title={entry.action}
      pill={entry.outcomeClass ? <OutcomePill outcome={entry.outcomeClass} /> : null}
      age={logged(entry.at, now)}
      meta={[entry.outcome, `run ${entry.runId}`]}
      extra={
        extras.length > 0 ? (
          <Facts
            items={extras.map(([label, key]) => [
              label,
              key === "message" && entry.message !== null ? (
                <MessageText key={key} text={entry.message} />
              ) : (
                entry[key]
              ),
            ])}
          />
        ) : null
      }
    />
  );
}

function TraceBody({ trace, now }: { trace: ClockTrace; now: number }) {
  const actions = trace.actions.toSorted((a, b) => a.at - b.at);
  return (
    <>
      <Facts
        items={[
          ["Bellhop sessions", linkText(trace.links.bellhopSessionIds)],
          ["Bellhop messages", linkText(trace.links.bellhopMessageIds)],
          ["Callboard messages", linkText(trace.links.callboardMessageIds)],
        ]}
      />
      <Subsection title="Actions" icon="wake" count={actions.length}>
        {actions.length === 0 ? (
          <EmptyState tick={false}>No actions.</EmptyState>
        ) : (
          <RowList>
            {actions.map((entry) => (
              <TraceAction key={entry.id} entry={entry} now={now} />
            ))}
          </RowList>
        )}
      </Subsection>
    </>
  );
}

function Trace({ client, id, localNow }: { client: Client; id: string; localNow: number }) {
  const fetcher = useCallback((signal: AbortSignal) => client.clockTrace(id, signal), [client, id]);
  const trace = usePoll(fetcher, CLOCK_MS);
  const error = trace.error ? (
    <SourceError
      source="Trace"
      message={describeError(trace.error)}
      since={trace.receivedAt === null ? undefined : { at: trace.receivedAt, now: localNow }}
    />
  ) : null;
  if (!trace.data) return error ?? <EmptyState tick={false}>Loading trace...</EmptyState>;
  return (
    <>
      {error}
      <Part part={trace.data.trace} now={nowOf(trace, localNow)}>
        {(data) => <TraceBody trace={data} now={nowOf(trace, localNow)} />}
      </Part>
    </>
  );
}

function Agents({ agents, now }: { agents: ClockAgent[]; now: number }) {
  if (agents.length === 0) return <EmptyState tick={false}>No agents.</EmptyState>;
  return (
    <RowList limit={10}>
      {agents.map((a) => (
        <Row
          key={a.agent}
          icon="fleet"
          tone={phaseRail(a.phase)}
          title={a.agent}
          pill={<PhasePill phase={a.phase} />}
          age={<When at={unixMs(a.lastActionAt)} now={now} />}
          meta={[
            <code key="trigger" className="ui-mono">
              {a.lastTriggerId ?? "—"}
            </code>,
          ]}
        />
      ))}
    </RowList>
  );
}

function Triggers({
  triggers,
  client,
  now,
  localNow,
}: {
  triggers: ClockTrigger[];
  client: Client;
  now: number;
  localNow: number;
}) {
  const [open, setOpen] = useState<string | null>(null);
  if (triggers.length === 0) return <EmptyState tick={false}>No recent triggers.</EmptyState>;
  const newest = triggers.toSorted((a, b) => b.at - a.at);
  return (
    <RowList limit={Math.max(10, newest.findIndex((t) => t.id === open) + 1)}>
      {newest.map((t) => (
        <Row
          key={t.id}
          icon="wake"
          title={t.source === null ? (t.target ?? "—") : `${t.source} → ${t.target ?? "—"}`}
          age={logged(t.at, now)}
          meta={[
            t.kind ?? (
              <code key="id" className="ui-mono">
                {t.id}
              </code>
            ),
            <Chip key="actions" icon="next">
              {plural(t.actions.length, "action")}
            </Chip>,
          ]}
          open={open === t.id}
          onToggle={(opened) =>
            setOpen((current) => (opened ? t.id : current === t.id ? null : current))
          }
          details={
            <>
              <code className="ui-mono">{t.id}</code>
              {open === t.id ? <Trace client={client} id={t.id} localNow={localNow} /> : null}
            </>
          }
        />
      ))}
    </RowList>
  );
}

function decisionText({ decision, reason }: StartCheck): string {
  const why = reason ? `: ${reason}` : "";
  if (decision === "allowed") return `Starts allowed${why}`;
  if (decision === "paused") return `Starts paused${why}`;
  if (decision === "unavailable") return `Start check unavailable, starts held${why}`;
  return `Start decision ${decision}${why}`;
}

const DECISIONS: Partial<Record<string, readonly [RailTone, string]>> = {
  allowed: ["ok", "Allowed"],
  paused: ["warn", "Held"],
  unavailable: ["warn", "Held"],
};

function StartDecision({ pause }: { pause: StartCheck }) {
  const [tone, label] = DECISIONS[pause.decision] ?? [undefined, sentence(pause.decision)];
  return (
    <RowList>
      <Row
        icon={pause.decision === "allowed" ? "play" : "pause"}
        tone={tone}
        title={decisionText(pause)}
        pill={<Pill tone={tone}>{label}</Pill>}
      />
    </RowList>
  );
}

function RunRow({ run, now }: { run: ClockRun; now: number }) {
  return (
    <Row
      icon="timer"
      tone={outcomeRail(run.outcomeClass)}
      title={run.job ?? "Unknown job"}
      pill={run.outcomeClass === null ? null : <OutcomePill outcome={run.outcomeClass} />}
      age={runDuration(run)}
      meta={[
        <Fragment key="started">{logged(run.startedAt, now, "started ")}</Fragment>,
        run.finishedAt === null ? (
          "no finish observed"
        ) : (
          <Fragment key="finished">{logged(run.finishedAt, now, "finished ")}</Fragment>
        ),
        `exit ${run.exit ?? "—"}`,
      ]}
    />
  );
}

function Runs({ runs, now, limit }: { runs: ClockRun[]; now: number; limit?: number }) {
  if (runs.length === 0) return <EmptyState tick={false}>No runs in the loaded log.</EmptyState>;
  return (
    <RowList limit={limit}>
      {runs.map((run) => (
        <RunRow key={run.runId} run={run} now={now} />
      ))}
    </RowList>
  );
}

function runDuration(run: ClockRun): string {
  if (run.durationMs !== null) return duration(run.durationMs);
  if (run.startedAt !== null && run.finishedAt !== null) {
    return duration((run.finishedAt - run.startedAt) * 1000);
  }
  return "—";
}

function Holds({ holds, now }: { holds: ClockHold[]; now: number }) {
  if (holds.length === 0) {
    return <EmptyState tick={false}>No pause holds in the loaded log.</EmptyState>;
  }
  return (
    <RowList>
      {holds.map((h) => (
        <Row
          key={h.id}
          icon="pause"
          title={h.action}
          age={logged(h.at, now)}
          meta={[h.decision, h.detail]}
        />
      ))}
    </RowList>
  );
}

interface OlderState {
  log: LoadedLog;
  generation: number;
  loading: boolean;
  error: { message: string; command?: string; rejected: string | null } | null;
}

function useOlderLog(client: Client, first: ClockLogPage | null) {
  const [state, setState] = useState<OlderState>(() => ({
    log: startLog(first),
    generation: 0,
    loading: false,
    error: null,
  }));
  const controller = useRef<AbortController | null>(null);

  useEffect(() => {
    if (!first) return;
    setState((s) =>
      restartsOn(s.log, first)
        ? { log: startLog(first), generation: s.generation + 1, loading: false, error: null }
        : { ...s, log: firstPageArrived(s.log, first) },
    );
  }, [first]);

  useEffect(() => () => controller.current?.abort(), []);

  const cursor = nextCursor(state.log, first);

  const loadOlder = async () => {
    if (cursor === null) return;
    const { generation } = state;
    controller.current?.abort();
    const own = new AbortController();
    controller.current = own;
    const settle = (update: (s: OlderState) => OlderState) =>
      setState((s) => (s.generation === generation ? update(s) : s));
    settle((s) => ({ ...s, loading: true, error: null }));
    try {
      const { log } = await client.clockLog(cursor, own.signal);
      if (own.signal.aborted) return;
      settle((s) =>
        log.ok
          ? {
              ...s,
              log: olderPageLoaded(s.log, log.data, {
                fetchedAt: log.fetchedAt,
                warnings: log.warnings,
                stale: log.stale,
              }),
              loading: false,
              error: null,
            }
          : {
              ...s,
              loading: false,
              error: {
                message: log.error.message,
                command: log.error.command,
                rejected: log.error.code === "invalid_cursor" ? cursor : null,
              },
            },
      );
    } catch (error) {
      if (own.signal.aborted) return;
      settle((s) => ({
        ...s,
        loading: false,
        error: { message: describeError(error), rejected: null },
      }));
    }
  };

  const refresh = () => {
    controller.current?.abort();
    setState((s) =>
      s.error?.rejected
        ? { ...s, log: awaitFresh(s.log, s.error.rejected), loading: false, error: null }
        : s,
    );
  };

  return {
    entries: state.log.kept,
    notes: state.log.notes,
    olderLoaded: state.log.cursor !== undefined,
    awaitingFresh: state.log.rejected !== null,
    cursor,
    loading: state.loading,
    error: state.error,
    loadOlder,
    refresh,
  };
}

function OlderNotes({ notes, now }: { notes: PageNote[]; now: number }) {
  return notes.map((note, index) => (
    // biome-ignore lint/suspicious/noArrayIndexKey: notes only grow, in load order
    <Fragment key={index}>
      {note.stale ? (
        <SourceError
          source="Older log"
          command={note.stale.command}
          message={note.stale.message}
          since={{ at: note.fetchedAt, now }}
        />
      ) : null}
      <Warnings warnings={note.warnings} />
    </Fragment>
  ));
}

function LoadOlder({ older }: { older: ReturnType<typeof useOlderLog> }) {
  if (older.error) {
    const rejected = older.error.rejected !== null;
    return (
      <>
        <SourceError
          source="Older log"
          command={older.error.command}
          message={older.error.message}
        />
        <div>
          <button
            type="button"
            className="ui-button"
            onClick={rejected ? older.refresh : () => void older.loadOlder()}
          >
            {rejected ? "Refresh from the first page" : "Retry"}
          </button>
        </div>
      </>
    );
  }
  if (older.awaitingFresh) {
    return <EmptyState tick={false}>Waiting for a fresh first page.</EmptyState>;
  }
  if (older.cursor === null) return <EmptyState tick={false}>No older log entries.</EmptyState>;
  return (
    <div>
      <button
        type="button"
        className="ui-button"
        disabled={older.loading}
        onClick={() => void older.loadOlder()}
      >
        {older.loading ? "Loading..." : "Load older"}
      </button>
    </div>
  );
}

function RunCards({ clock, client, now }: { clock: ClockResponse; client: Client; now: number }) {
  const first = clock.log.ok ? clock.log.data : null;
  const older = useOlderLog(client, first);
  const runs = useMemo(() => groupRuns(older.entries), [older.entries]);
  const holds = useMemo(() => pauseHolds(older.entries), [older.entries]);
  return (
    <>
      <Card title="Recent runs" icon="history" domain="clock">
        <Part part={clock.log} now={now}>
          {() => (
            <>
              <OlderNotes notes={older.notes} now={now} />
              <Runs runs={runs} now={now} limit={older.olderLoaded ? undefined : 10} />
              <LoadOlder older={older} />
            </>
          )}
        </Part>
      </Card>
      <Card title="Pause holds" icon="pause" domain="clock">
        <Part part={clock.log} now={now}>
          {() => <Holds holds={holds} now={now} />}
        </Part>
      </Card>
    </>
  );
}

const leftoverCount = (leftovers: LeftoverSessions | undefined) =>
  leftovers?.state === "reported" && fullyCovered(leftovers) ? leftovers.findings.length : null;

function ClockHeader({ clock }: { clock: ClockResponse | null }) {
  const health = clock?.health.ok ? clock.health.data : null;
  const checks = clock?.selfcheck.ok ? clock.selfcheck.data.checks : null;
  const unhealthy = health?.jobs.filter((job) => !job.healthy).length;
  const failed = checks?.filter((check) => !check.pass).length;
  const leftovers = health && leftoverCount(health.leftoverSessions);
  return (
    <PageHeader
      title="Clock"
      icon="clock"
      domain="clock"
      summary={
        health
          ? `slimemold ${health.version}${health.commit ? ` (${health.commit})` : ""}`
          : "Jobs, restarts and health"
      }
      stats={
        <>
          <Stat
            icon="timer"
            value={unhealthy}
            label="Unhealthy jobs"
            tone={unhealthy ? "bad" : "ok"}
          />
          <Stat
            icon="shield"
            value={failed}
            label="Failed self-checks"
            tone={failed ? "bad" : "ok"}
          />
          <Stat
            icon="ghost"
            value={leftovers}
            label="Leftover sessions"
            tone={leftovers ? "bad" : "ok"}
            unknownHint="Not reported in full"
          />
        </>
      }
    />
  );
}

export function ClockView({ client, localNow }: { client: Client; localNow: number }) {
  const clock = usePoll(client.clock, CLOCK_MS);
  const triggers = usePoll(client.clockTriggers, CLOCK_MS);
  useReportFreshness(CLOCK_MS, clock, triggers);
  const now = nowOf(clock, localNow);
  const triggersNow = nowOf(triggers, localNow);
  return (
    <>
      <Banner errors={[clock, triggers]} localNow={localNow} />
      <ClockHeader clock={clock.data} />
      <CardGrid>
        <CardColumn span={7}>
          {clock.data ? (
            <>
              <Card title="Starts" icon="play" domain="clock">
                <Part part={clock.data.pause} now={now}>
                  {(pause) => <StartDecision pause={pause} />}
                </Part>
              </Card>
              <Card title="Jobs" icon="timer" domain="clock">
                <Part part={clock.data.health} now={now}>
                  {(health) => <Jobs jobs={health.jobs} now={now} />}
                </Part>
              </Card>
              <RunCards clock={clock.data} client={client} now={now} />
            </>
          ) : (
            <Loading name="Jobs" icon="timer" domain="clock" />
          )}
          {triggers.data ? (
            <Card title="Recent triggers" icon="wake" domain="clock">
              <Part part={triggers.data.triggers} now={triggersNow}>
                {(data) => (
                  <Triggers
                    triggers={data.triggers}
                    client={client}
                    now={triggersNow}
                    localNow={localNow}
                  />
                )}
              </Part>
            </Card>
          ) : null}
        </CardColumn>
        <CardColumn span={5}>
          {triggers.data ? (
            <Card title="Agents" icon="fleet" domain="fleet">
              <Part part={triggers.data.triggers} now={triggersNow}>
                {(data) => <Agents agents={data.agents} now={triggersNow} />}
              </Part>
            </Card>
          ) : (
            <Loading name="Agents" icon="fleet" domain="fleet" />
          )}
          {clock.data ? (
            <>
              <Card title="Self-check" icon="shield" domain="clock">
                <Part part={clock.data.selfcheck} now={now}>
                  {(selfcheck) => <SelfChecks selfcheck={selfcheck} />}
                </Part>
              </Card>
              {clock.data.health.ok ? (
                <Card title="Leftover sessions" icon="ghost" domain="clock">
                  <Leftovers leftovers={clock.data.health.data.leftoverSessions} now={now} />
                </Card>
              ) : null}
            </>
          ) : null}
        </CardColumn>
      </CardGrid>
    </>
  );
}
