import type { FleetResponse, HealthCheck, SessionView, Sourced, StewardView } from "../shared/api";
import { Part } from "./Part";
import { PassPill, PhasePill, plural } from "./pills";
import { ago, clockTime } from "./time";
import { Card, CardColumn, EmptyState, Facts, PageHeader, Pill, Row, RowList, Stat } from "./ui";

const partCount = <T,>(part: Sourced<T[]>, test: (item: T) => boolean = () => true) =>
  part.ok ? part.data.filter(test).length : null;

const phaseCount = (fleet: FleetResponse, phase: string) => {
  const stewards = partCount(fleet.stewards, (steward) => steward.session?.phase === phase);
  const others = partCount(fleet.otherSessions, (session) => session.phase === phase);
  return stewards === null || others === null ? null : stewards + others;
};

export function FleetHeader({ fleet }: { fleet: FleetResponse | null }) {
  const failing = fleet && partCount(fleet.health, (check) => !check.ok);
  return (
    <PageHeader
      title="Fleet"
      summary={
        fleet
          ? `${plural(partCount(fleet.stewards), "steward")} and ${plural(
              partCount(fleet.otherSessions),
              "other live session",
            )}`
          : "Loading..."
      }
      stats={
        <>
          <Stat value={fleet && phaseCount(fleet, "working")} label="Working" />
          <Stat value={fleet && phaseCount(fleet, "idle")} label="Idle" />
          <Stat value={failing} label="Failing checks" tone={failing ? "bad" : undefined} />
        </>
      }
    />
  );
}

export function StewardRow({ steward, now }: { steward: StewardView; now: number }) {
  const { session } = steward;
  const missing = steward.sessionId === null ? "Unbound" : "Session not found";
  const queued = steward.pending ? ` (${steward.pending} queued)` : "";
  return (
    <Row
      title={steward.name}
      pill={
        <>
          {steward.reachable === false ? <Pill tone="bad">Unreachable</Pill> : null}
          {steward.bindingState === "failed" ? <Pill tone="bad">Binding failed</Pill> : null}
          {session ? <PhasePill phase={session.phase} /> : <Pill tone="neutral">{missing}</Pill>}
        </>
      }
      age={session ? ago(session.observedAt, now) : null}
      meta={[
        steward.harness ?? "no harness",
        session ? (session.model ?? "model —") : null,
        session ? plural(session.turns, "turn") : null,
        session ? plural(session.subagents, "subagent") : null,
      ]}
      details={
        <Facts
          items={[
            ["Binding", steward.bindingState],
            ["Started by", steward.cause],
            [
              "Delivery",
              steward.reachable === null
                ? queued
                  ? `—${queued}`
                  : null
                : `${steward.reachable ? "reachable" : "unreachable"}${queued}`,
            ],
            ...(steward.detail ? [["Detail", steward.detail] as const] : []),
          ]}
        />
      }
    />
  );
}

function SessionRow({ session, now }: { session: SessionView; now: number }) {
  const place = [session.repo, session.branch].filter(Boolean).join(" / ");
  return (
    <Row
      title={session.title ?? "Untitled session"}
      pill={<PhasePill phase={session.phase} />}
      age={ago(session.observedAt, now)}
      meta={[
        session.harness,
        place ? (
          <code key="place" className="ui-mono">
            {place}
          </code>
        ) : null,
        `started ${session.startedAt ? clockTime(session.startedAt) : "—"}`,
      ]}
    />
  );
}

function Health({ checks }: { checks: HealthCheck[] }) {
  if (checks.length === 0) return <EmptyState tick={false}>No health checks.</EmptyState>;
  return (
    <RowList>
      {checks.map((check) => (
        <Row
          key={check.name}
          title={check.name}
          pill={<PassPill ok={check.ok} words={["Passing", "Failing"]} />}
          meta={[check.detail]}
        />
      ))}
    </RowList>
  );
}

export function Fleet({ fleet, now }: { fleet: FleetResponse; now: number }) {
  return (
    <CardColumn span={7}>
      <Card title="Stewards" count={partCount(fleet.stewards)}>
        <Part part={fleet.stewards} now={now}>
          {(stewards) =>
            stewards.length === 0 ? (
              <EmptyState tick={false}>No stewards.</EmptyState>
            ) : (
              <RowList>
                {stewards.map((steward) => (
                  <StewardRow key={steward.name} steward={steward} now={now} />
                ))}
              </RowList>
            )
          }
        </Part>
      </Card>
      <Card title="Other live sessions" count={partCount(fleet.otherSessions)}>
        <Part part={fleet.otherSessions} now={now}>
          {(sessions) =>
            sessions.length === 0 ? (
              <EmptyState tick={false}>No other live sessions.</EmptyState>
            ) : (
              <RowList limit={10}>
                {sessions.map((session) => (
                  <SessionRow key={session.id} session={session} now={now} />
                ))}
              </RowList>
            )
          }
        </Part>
      </Card>
    </CardColumn>
  );
}

export function HealthCard({ health, now }: { health: FleetResponse["health"]; now: number }) {
  return (
    <Card title="Health">
      <Part part={health} now={now}>
        {(checks) => <Health checks={checks} />}
      </Part>
    </Card>
  );
}
