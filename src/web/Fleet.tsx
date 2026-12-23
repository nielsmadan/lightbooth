import type {
  FleetResponse,
  HealthCheck,
  SessionView,
  Sourced,
  StewardView,
  WorkResponse,
} from "../shared/api";
import { groupByOwnerGroup } from "./groups";
import { Part } from "./Part";
import { PassPill, PhasePill, plural } from "./pills";
import { isUntitled, sessionTitle } from "./sessionTitle";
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
        fleet ? (
          `${plural(partCount(fleet.stewards), "agent")} and ${plural(
            partCount(fleet.otherSessions),
            "other live session",
          )}`
        ) : (
          <span className="ui-invisible">0 agents and 0 other live sessions</span>
        )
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

const absentWord = (bindingState: StewardView["bindingState"]) =>
  bindingState === null || bindingState === "failed"
    ? "Not running"
    : bindingState === "starting"
      ? "Starting"
      : "Session not found";

function StewardPills({ steward }: { steward: StewardView }) {
  const { session, bindingState, detail, reachable } = steward;
  // bellhop also marks the binding of an ended session as failed
  const startFailed = bindingState === "failed" && detail?.startsWith("start failed") === true;
  return (
    <>
      {reachable === false ? <Pill tone="bad">Unreachable</Pill> : null}
      {startFailed ? <Pill tone="bad">Start failed</Pill> : null}
      {session && bindingState === "failed" && !startFailed ? (
        <Pill tone="bad">Binding failed</Pill>
      ) : null}
      {session ? (
        <PhasePill phase={session.phase} />
      ) : startFailed ? null : (
        <Pill tone="neutral">{absentWord(bindingState)}</Pill>
      )}
    </>
  );
}

export function StewardRow({ steward, now }: { steward: StewardView; now: number }) {
  const { session } = steward;
  const queued = steward.pending ? ` (${steward.pending} queued)` : "";
  return (
    <Row
      title={steward.name}
      pill={<StewardPills steward={steward} />}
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
  const code = (text: string | null) =>
    text ? (
      <code key="place" className="ui-mono">
        {text}
      </code>
    ) : null;
  return (
    <Row
      title={sessionTitle(session)}
      pill={<PhasePill phase={session.phase} />}
      age={ago(session.observedAt, now)}
      meta={
        isUntitled(session)
          ? [code(session.branch)]
          : [
              session.harness,
              code(place),
              `started ${session.startedAt ? clockTime(session.startedAt) : "—"}`,
            ]
      }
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

function Agents({
  stewards,
  work,
  now,
}: {
  stewards: FleetResponse["stewards"];
  work: WorkResponse | null;
  now: number;
}) {
  const rows = (agents: StewardView[]) =>
    agents.length === 0 ? (
      <EmptyState tick={false}>No agents.</EmptyState>
    ) : (
      <RowList>
        {agents.map((steward) => (
          <StewardRow key={steward.name} steward={steward} now={now} />
        ))}
      </RowList>
    );
  const owners = work?.work?.ok
    ? new Map(work.work.data.owners.map((owner) => [owner.name, owner.group]))
    : null;
  const groups =
    stewards.ok && owners
      ? groupByOwnerGroup(stewards.data, (steward) => owners.get(steward.name))
      : [];
  if (!stewards.ok || groups.length === 0) {
    return (
      <Card title="Agents" count={partCount(stewards)}>
        <Part part={stewards} now={now}>
          {rows}
        </Part>
      </Card>
    );
  }
  return groups.map((group, index) => (
    <Card key={group.name} title={group.label} count={group.items.length}>
      {index === 0 ? (
        <Part part={{ ...stewards, data: group.items }} now={now}>
          {rows}
        </Part>
      ) : (
        rows(group.items)
      )}
    </Card>
  ));
}

export function Fleet({
  fleet,
  work = null,
  now,
}: {
  fleet: FleetResponse;
  work?: WorkResponse | null;
  now: number;
}) {
  return (
    <CardColumn span={7}>
      <Agents stewards={fleet.stewards} work={work} now={now} />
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
