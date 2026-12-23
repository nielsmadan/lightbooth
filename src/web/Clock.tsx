import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type {
  ClockAgent,
  ClockHealth,
  ClockJob,
  ClockLogEntry,
  ClockLogPage,
  ClockResponse,
  ClockSelfCheck,
  ClockTrace,
  ClockTrigger,
  ClockTriggers,
  LeftoverFinding,
  LeftoverSessions,
  Sourced,
  StartCheck,
} from "../shared/api";
import { type ClockHold, type ClockRun, groupRuns, pauseHolds } from "../shared/clock";
import { type Client, describeError } from "./api";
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
import { Part } from "./Part";
import { Banner, Loading, nowOf, useReportFreshness } from "./shell";
import { ago, clockTime, duration, unixIso } from "./time";
import { usePoll } from "./usePoll";

const CLOCK_MS = 30_000;

const at = (seconds: number) => clockTime(unixIso(seconds));
const age = (seconds: number | null, now: number, none = "never") =>
  seconds === null ? none : ago(unixIso(seconds), now);

function outcomeClassName(outcomeClass: string | null): string {
  return outcomeClass && ["ok", "error", "skipped", "pending"].includes(outcomeClass)
    ? `outcome ${outcomeClass}`
    : "outcome";
}

function Slots({ slots, now }: { slots: number[]; now: number }) {
  if (slots.length === 0) return <>none</>;
  const newest = Math.max(...slots);
  return (
    <>
      {slots.length}, newest {age(newest, now)}
    </>
  );
}

function JobCard({ job, now }: { job: ClockJob; now: number }) {
  return (
    <article className="card">
      <header>
        <span
          className={`dot ${job.healthy ? "working" : "bad"}`}
          role="img"
          aria-label={job.healthy ? "healthy" : "unhealthy"}
        />
        <strong>{job.name}</strong>
        <span className={job.healthy ? "muted" : "fail-text"}>
          {job.healthy ? "healthy" : "unhealthy"}
        </span>
      </header>
      {job.reason ? <p className="reason">{job.reason}</p> : null}
      <dl>
        <dt>last run</dt>
        <dd>{age(job.lastRunAt, now)}</dd>
        <dt>last success</dt>
        <dd>{age(job.lastSuccessAt, now)}</dd>
        <dt>last error</dt>
        <dd>
          {job.lastError ? (
            <>
              {job.lastError.message} <span className="muted">{age(job.lastError.at, now)}</span>
            </>
          ) : (
            "none"
          )}
        </dd>
        <dt>launchd exit</dt>
        <dd>{job.launchdLastExit ?? "-"}</dd>
        <dt>failed (24 h)</dt>
        <dd>{job.failedRuns === null ? "-" : job.failedRuns.length}</dd>
        <dt>missed slots</dt>
        <dd>
          <Slots slots={job.missedSlots} now={now} />
        </dd>
        <dt>history gaps</dt>
        <dd>
          {job.unobservedSlots === null ? "-" : <Slots slots={job.unobservedSlots} now={now} />}
        </dd>
      </dl>
    </article>
  );
}

function SelfChecks({ selfcheck }: { selfcheck: ClockSelfCheck }) {
  return (
    <ul className="health">
      {selfcheck.checks.map((check) => (
        <li key={check.name} className={check.pass ? "ok" : "fail"}>
          <strong>{check.pass ? "passed" : "failed"}</strong> {check.name}
          {check.message ? <span className="muted"> {check.message}</span> : null}
        </li>
      ))}
    </ul>
  );
}

const REASONS: Record<string, string> = {
  duplicate: "duplicate: another launch holds the live binding",
  unbound: "unbound: no binding, or the binding failed",
  ended: "ended: the native process exited, another is still live",
};

const issueText = (code: string) => code.replaceAll("_", " ");

function Finding({ finding, now }: { finding: LeftoverFinding; now: number }) {
  return (
    <li>
      <div>
        <strong>{finding.agent}</strong> {finding.harness}{" "}
        <span className="fail-text">{REASONS[finding.reason] ?? finding.reason}</span>
      </div>
      <dl>
        <dt>launch</dt>
        <dd>{finding.launchId}</dd>
        <dt>session</dt>
        <dd>{finding.sessionId ?? "unknown"}</dd>
        <dt>processes</dt>
        <dd>
          {finding.processes
            .map((process) => `pid ${process.pid} started ${age(process.startedAt, now)}`)
            .join(", ")}
        </dd>
      </dl>
    </li>
  );
}

function Leftovers({ leftovers, now }: { leftovers: LeftoverSessions | undefined; now: number }) {
  if (leftovers === undefined) {
    return <p className="muted">Not reported by this Lightbooth server.</p>;
  }
  if (leftovers.state === "absent") {
    return <p className="muted">Not reported by this slimemold version.</p>;
  }
  if (leftovers.state === "unreadable") {
    return <p className="stale">Coverage gap: the leftover-session report could not be read.</p>;
  }
  const gaps = [
    ...leftovers.issues.map(issueText),
    ...(leftovers.unreadableFindings > 0
      ? [`${leftovers.unreadableFindings} findings unreadable`]
      : []),
  ];
  const clear = leftovers.status === "ok" && gaps.length === 0;
  return (
    <>
      {clear ? null : (
        <p className="stale">
          Coverage gap: inventory {leftovers.status}
          {gaps.length > 0 ? ` (${gaps.join(", ")})` : ""}
        </p>
      )}
      {leftovers.findings.length > 0 ? (
        <ul className="leftovers">
          {leftovers.findings.map((finding) => (
            <Finding key={finding.id} finding={finding} now={now} />
          ))}
        </ul>
      ) : (
        <p className="muted">
          {clear ? "No leftovers observed." : "No verified leftovers, but coverage is incomplete."}
        </p>
      )}
    </>
  );
}

function HealthPanel({
  health,
  selfcheck,
  now,
}: {
  health: Sourced<ClockHealth>;
  selfcheck: Sourced<ClockSelfCheck>;
  now: number;
}) {
  return (
    <section className="clock-health" aria-labelledby="clock-health-h">
      <h2 id="clock-health-h">Clock health</h2>
      <Part part={health} now={now}>
        {(data) => (
          <>
            <p className="muted">
              slimemold {data.version}
              {data.commit ? ` (${data.commit})` : ""}
            </p>
            {data.jobs.length === 0 ? (
              <p className="muted">No jobs.</p>
            ) : (
              <div className="cards">
                {data.jobs.map((job) => (
                  <JobCard key={job.name} job={job} now={now} />
                ))}
              </div>
            )}
            <h3>Leftover sessions</h3>
            <Leftovers leftovers={data.leftoverSessions} now={now} />
          </>
        )}
      </Part>
      <h3>Self-check</h3>
      <Part part={selfcheck} now={now}>
        {(data) => <SelfChecks selfcheck={data} />}
      </Part>
    </section>
  );
}

function Links({ ids }: { ids: string[] | null }) {
  if (ids === null) return <>unavailable</>;
  if (ids.length === 0) return <>none</>;
  return <>{ids.join(", ")}</>;
}

const ACTION_EXTRAS = [
  ["job", "job"],
  ["exit", "exit"],
  ["decision", "decision"],
  ["session", "sessionId"],
  ["bellhop message", "bellhopMessageId"],
  ["message", "message"],
  ["cause", "cause"],
  ["detail", "detail"],
] as const satisfies readonly (readonly [string, keyof ClockLogEntry])[];

function TraceAction({ entry }: { entry: ClockLogEntry }) {
  const extras = ACTION_EXTRAS.filter(([, key]) => entry[key] !== null);
  return (
    <li className="action-item">
      <div>
        <time dateTime={unixIso(entry.at)}>{at(entry.at)}</time> <strong>{entry.action}</strong>{" "}
        {entry.outcome}{" "}
        <span className={outcomeClassName(entry.outcomeClass)}>{entry.outcomeClass}</span>
      </div>
      <dl>
        <dt>run</dt>
        <dd>{entry.runId}</dd>
        {extras.map(([label, key]) => (
          <Extra key={key} label={label} value={entry[key]} />
        ))}
      </dl>
    </li>
  );
}

function Extra({ label, value }: { label: string; value: string | number | null }) {
  return (
    <>
      <dt>{label}</dt>
      <dd>{value}</dd>
    </>
  );
}

function TraceBody({ trace }: { trace: ClockTrace }) {
  const actions = trace.actions.toSorted((a, b) => a.at - b.at);
  return (
    <>
      {actions.length === 0 ? (
        <p className="muted">No actions.</p>
      ) : (
        <ol className="actions">
          {actions.map((entry) => (
            <TraceAction key={entry.id} entry={entry} />
          ))}
        </ol>
      )}
      <dl className="links">
        <dt>bellhop sessions</dt>
        <dd>
          <Links ids={trace.links.bellhopSessionIds} />
        </dd>
        <dt>bellhop messages</dt>
        <dd>
          <Links ids={trace.links.bellhopMessageIds} />
        </dd>
        <dt>callboard messages</dt>
        <dd>
          <Links ids={trace.links.callboardMessageIds} />
        </dd>
      </dl>
    </>
  );
}

function Trace({ client, id, localNow }: { client: Client; id: string; localNow: number }) {
  const fetcher = useCallback((signal: AbortSignal) => client.clockTrace(id, signal), [client, id]);
  const trace = usePoll(fetcher, CLOCK_MS);
  if (trace.error && !trace.data) {
    return (
      <p className="error-box" role="alert">
        {describeError(trace.error)}
      </p>
    );
  }
  if (!trace.data) return <p className="muted">Loading trace...</p>;
  return (
    <div className="trace">
      {trace.error ? (
        <p className="stale" role="alert">
          refresh failed: {describeError(trace.error)}
        </p>
      ) : null}
      <Part part={trace.data.trace} now={nowOf(trace, localNow)}>
        {(data) => <TraceBody trace={data} />}
      </Part>
    </div>
  );
}

function Agents({ agents, now }: { agents: ClockAgent[]; now: number }) {
  if (agents.length === 0) return <p className="muted">No agents.</p>;
  return (
    <div className="scroll">
      <table>
        <thead>
          <tr>
            <th scope="col">agent</th>
            <th scope="col">phase</th>
            <th scope="col">last trigger</th>
            <th scope="col">last action</th>
          </tr>
        </thead>
        <tbody>
          {agents.map((a) => (
            <tr key={a.agent}>
              <td>{a.agent}</td>
              <td>{a.phase ?? "unknown"}</td>
              <td>{a.lastTriggerId ?? "-"}</td>
              <td>{age(a.lastActionAt, now, "-")}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Triggers({
  triggers,
  client,
  localNow,
}: {
  triggers: ClockTrigger[];
  client: Client;
  localNow: number;
}) {
  const [open, setOpen] = useState<string | null>(null);
  if (triggers.length === 0) return <p className="muted">No recent triggers.</p>;
  const sorted = triggers.toSorted((a, b) => b.at - a.at);
  return (
    <ul className="triggers">
      {sorted.map((t) => {
        const expanded = open === t.id;
        return (
          <li key={t.id} className="trigger-item">
            <button
              type="button"
              className="trigger"
              aria-expanded={expanded}
              onClick={() => setOpen(expanded ? null : t.id)}
            >
              <time dateTime={unixIso(t.at)}>{at(t.at)}</time> <strong>{t.kind ?? "-"}</strong>{" "}
              {t.source ?? "-"} → {t.target ?? "-"}{" "}
              <span className="muted">
                {t.actions.length} {t.actions.length === 1 ? "action" : "actions"}
              </span>
            </button>
            {expanded ? (
              <>
                <p className="muted trace-id">{t.id}</p>
                <Trace client={client} id={t.id} localNow={localNow} />
              </>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}

function TriggersPanel({
  triggers,
  client,
  now,
  localNow,
}: {
  triggers: Sourced<ClockTriggers>;
  client: Client;
  now: number;
  localNow: number;
}) {
  return (
    <section className="clock-triggers" aria-labelledby="clock-triggers-h">
      <h2 id="clock-triggers-h">Restarts and phases</h2>
      <Part part={triggers} now={now}>
        {(data) => (
          <>
            <Agents agents={data.agents} now={now} />
            <h3>Recent triggers</h3>
            <Triggers triggers={data.triggers} client={client} localNow={localNow} />
          </>
        )}
      </Part>
    </section>
  );
}

function decisionText({ decision, reason }: StartCheck): string {
  const why = reason ? `: ${reason}` : "";
  if (decision === "allowed") return `Starts allowed${why}`;
  if (decision === "paused") return `Starts paused${why}`;
  if (decision === "unavailable") return `Start check unavailable, starts held${why}`;
  return `Start decision ${decision}${why}`;
}

function PauseBanner({ pause }: { pause: StartCheck }) {
  const held = pause.decision === "paused" || pause.decision === "unavailable";
  const kind = pause.decision === "allowed" ? "allowed" : held ? "held" : "other";
  return <p className={`decision ${kind}`}>{decisionText(pause)}</p>;
}

function Runs({ runs }: { runs: ClockRun[] }) {
  if (runs.length === 0) return <p className="muted">No runs in the loaded log.</p>;
  return (
    <div className="scroll">
      <table>
        <thead>
          <tr>
            <th scope="col">job</th>
            <th scope="col">started</th>
            <th scope="col">finished</th>
            <th scope="col">duration</th>
            <th scope="col">exit</th>
            <th scope="col">outcome</th>
          </tr>
        </thead>
        <tbody>
          {runs.map((r) => (
            <tr key={r.runId}>
              <td>{r.job ?? "unknown"}</td>
              <td>{r.startedAt === null ? "unknown" : at(r.startedAt)}</td>
              <td>{r.finishedAt === null ? "no finish observed" : at(r.finishedAt)}</td>
              <td>{runDuration(r)}</td>
              <td>{r.exit ?? "-"}</td>
              <td>
                {r.outcomeClass === null ? (
                  "-"
                ) : (
                  <span className={outcomeClassName(r.outcomeClass)}>{r.outcomeClass}</span>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function runDuration(run: ClockRun): string {
  if (run.durationMs !== null) return duration(run.durationMs);
  if (run.startedAt !== null && run.finishedAt !== null) {
    return duration((run.finishedAt - run.startedAt) * 1000);
  }
  return "-";
}

function Holds({ holds }: { holds: ClockHold[] }) {
  if (holds.length === 0) return <p className="muted">No pause holds in the loaded log.</p>;
  return (
    <ul className="plain holds">
      {holds.map((h) => (
        <li key={h.id}>
          <time dateTime={unixIso(h.at)}>{at(h.at)}</time> <strong>{h.action}</strong> {h.decision}
          {h.detail ? <span className="muted"> {h.detail}</span> : null}
        </li>
      ))}
    </ul>
  );
}

interface OlderState {
  log: LoadedLog;
  generation: number;
  loading: boolean;
  error: { message: string; rejected: string | null } | null;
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
    awaitingFresh: state.log.rejected !== null,
    cursor,
    loading: state.loading,
    error: state.error,
    loadOlder,
    refresh,
  };
}

function OlderNotes({ notes, now }: { notes: PageNote[]; now: number }) {
  if (notes.length === 0) return null;
  return (
    <div className="part">
      {notes.map((note, index) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: notes only grow, in load order
        <div key={index}>
          {note.stale ? (
            <p className="stale">
              older page stale since {ago(note.fetchedAt, now)}: <code>{note.stale.command}</code>{" "}
              {note.stale.message}
            </p>
          ) : null}
          {note.warnings.length > 0 ? (
            <ul className="warnings">
              {note.warnings.map((warning, w) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: warnings are an ordered, static list
                <li key={w}>{warning}</li>
              ))}
            </ul>
          ) : null}
        </div>
      ))}
    </div>
  );
}

function LoadOlder({ older }: { older: ReturnType<typeof useOlderLog> }) {
  if (older.error) {
    return (
      <div className="older">
        <p className="error-box" role="alert">
          {older.error.message}
        </p>
        {older.error.rejected !== null ? (
          <button type="button" onClick={older.refresh}>
            Refresh from the first page
          </button>
        ) : (
          <button type="button" onClick={() => void older.loadOlder()}>
            Retry
          </button>
        )}
      </div>
    );
  }
  if (older.awaitingFresh) {
    return <p className="muted older">Waiting for a fresh first page.</p>;
  }
  if (older.cursor === null) return <p className="muted older">No older log entries.</p>;
  return (
    <div className="older">
      <button type="button" disabled={older.loading} onClick={() => void older.loadOlder()}>
        {older.loading ? "Loading..." : "Load older"}
      </button>
    </div>
  );
}

function RunsPanel({ clock, client, now }: { clock: ClockResponse; client: Client; now: number }) {
  const first = clock.log.ok ? clock.log.data : null;
  const older = useOlderLog(client, first);
  const runs = useMemo(() => groupRuns(older.entries), [older.entries]);
  const holds = useMemo(() => pauseHolds(older.entries), [older.entries]);
  return (
    <section className="clock-runs" aria-labelledby="clock-runs-h">
      <h2 id="clock-runs-h">Runs and pause</h2>
      <Part part={clock.pause} now={now}>
        {(pause) => <PauseBanner pause={pause} />}
      </Part>
      <Part part={clock.log} now={now}>
        {() => (
          <>
            <h3>Recent runs</h3>
            <Runs runs={runs} />
            <h3>Pause holds</h3>
            <Holds holds={holds} />
            <OlderNotes notes={older.notes} now={now} />
            <LoadOlder older={older} />
          </>
        )}
      </Part>
    </section>
  );
}

export function ClockView({ client, localNow }: { client: Client; localNow: number }) {
  const clock = usePoll(client.clock, CLOCK_MS);
  const triggers = usePoll(client.clockTriggers, CLOCK_MS);
  useReportFreshness(CLOCK_MS, clock, triggers);
  return (
    <>
      <Banner errors={[clock, triggers]} localNow={localNow} />
      <main className="clock-layout">
        {clock.data ? (
          <HealthPanel
            health={clock.data.health}
            selfcheck={clock.data.selfcheck}
            now={nowOf(clock, localNow)}
          />
        ) : (
          <Loading name="Clock health" area="clock-health" />
        )}
        {triggers.data ? (
          <TriggersPanel
            triggers={triggers.data.triggers}
            client={client}
            now={nowOf(triggers, localNow)}
            localNow={localNow}
          />
        ) : (
          <Loading name="Restarts and phases" area="clock-triggers" />
        )}
        {clock.data ? (
          <RunsPanel clock={clock.data} client={client} now={nowOf(clock, localNow)} />
        ) : (
          <Loading name="Runs and pause" area="clock-runs" />
        )}
      </main>
    </>
  );
}
