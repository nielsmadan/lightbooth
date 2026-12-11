import type {
  FleetResponse,
  HealthCheck,
  Open,
  Phase,
  SessionView,
  StewardView,
} from "../shared/api";
import { Part } from "./Part";
import { ago, clockTime } from "./time";

function phaseClass(phase: Open<Phase>): "working" | "idle" | "other" {
  return phase === "working" ? "working" : phase === "idle" ? "idle" : "other";
}

function PhaseDot({ phase }: { phase: Open<Phase> }) {
  return <span className={`dot ${phaseClass(phase)}`} role="img" aria-label={`phase ${phase}`} />;
}

export function StewardCard({ steward, now }: { steward: StewardView; now: number }) {
  const { session } = steward;
  const unbound = steward.sessionId === null;
  return (
    <article className="card">
      <header>
        {session ? (
          <PhaseDot phase={session.phase} />
        ) : (
          <span
            className="dot other"
            role="img"
            aria-label={unbound ? "unbound" : "session not found"}
          />
        )}
        <strong>{steward.name}</strong>
        <span className="muted">{steward.harness ?? "no harness"}</span>
      </header>
      <dl>
        <dt>binding</dt>
        <dd>{steward.bindingState ?? "unknown"}</dd>
        {session ? (
          <>
            <dt>phase</dt>
            <dd>{session.phase}</dd>
            <dt>model</dt>
            <dd>{session.model ?? "-"}</dd>
            <dt>turns</dt>
            <dd>{session.turns ?? "-"}</dd>
            <dt>subagents</dt>
            <dd>{session.subagents ?? "-"}</dd>
            <dt>seen</dt>
            <dd>{ago(session.observedAt, now)}</dd>
          </>
        ) : (
          <>
            <dt>session</dt>
            <dd>{unbound ? "unbound" : "session not found"}</dd>
          </>
        )}
        <dt>started by</dt>
        <dd>{steward.cause ?? "-"}</dd>
        <dt>delivery</dt>
        <dd>
          {steward.reachable === null ? "unknown" : steward.reachable ? "reachable" : "unreachable"}
          {steward.pending ? ` (${steward.pending} queued)` : ""}
        </dd>
      </dl>
      {steward.detail ? <p className="muted">{steward.detail}</p> : null}
    </article>
  );
}

function Health({ checks }: { checks: HealthCheck[] }) {
  return (
    <ul className="health">
      {checks.map((check) => (
        <li key={check.name} className={check.ok ? "ok" : "fail"}>
          <strong>{check.ok ? "ok" : "failing"}</strong> {check.name}
          {check.detail ? <span className="muted"> {check.detail}</span> : null}
        </li>
      ))}
    </ul>
  );
}

function SessionsTable({ sessions, now }: { sessions: SessionView[]; now: number }) {
  if (sessions.length === 0) return <p className="muted">No other live sessions.</p>;
  return (
    <div className="scroll">
      <table>
        <thead>
          <tr>
            <th scope="col">harness</th>
            <th scope="col">title</th>
            <th scope="col">phase</th>
            <th scope="col">repo / branch</th>
            <th scope="col">started</th>
            <th scope="col">last seen</th>
          </tr>
        </thead>
        <tbody>
          {sessions.map((s) => (
            <tr key={s.id}>
              <td>{s.harness}</td>
              <td>{s.title ?? "-"}</td>
              <td>
                <PhaseDot phase={s.phase} /> {s.phase}
              </td>
              <td>{[s.repo, s.branch].filter(Boolean).join(" / ") || "-"}</td>
              <td>{s.startedAt ? clockTime(s.startedAt) : "-"}</td>
              <td>{ago(s.observedAt, now)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function Fleet({ fleet, now }: { fleet: FleetResponse; now: number }) {
  return (
    <section className="fleet" aria-labelledby="fleet-h">
      <h2 id="fleet-h">Alive</h2>
      <Part part={fleet.stewards} now={now}>
        {(stewards) => (
          <div className="cards">
            {stewards.map((s) => (
              <StewardCard key={s.name} steward={s} now={now} />
            ))}
          </div>
        )}
      </Part>
      <h3>Health</h3>
      <Part part={fleet.health} now={now}>
        {(checks) => <Health checks={checks} />}
      </Part>
      <h3>Other live sessions</h3>
      <Part part={fleet.otherSessions} now={now}>
        {(sessions) => <SessionsTable sessions={sessions} now={now} />}
      </Part>
    </section>
  );
}
