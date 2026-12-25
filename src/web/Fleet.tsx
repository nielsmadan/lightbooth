import type {
  FleetResponse,
  HealthCheck,
  SessionView,
  Sourced,
  StewardView,
  WorkResponse,
} from "../shared/api";
import { CheckList } from "./CheckList";
import { groupByOwnerGroup } from "./groups";
import { Part } from "./Part";
import { PassPill, PhasePill, passRail, phaseRail, plural, type RailTone } from "./pills";
import { SessionName } from "./SessionName";
import { isUntitled, sessionTitle, untitledStart } from "./sessionTitle";
import {
  Card,
  CardColumn,
  Chip,
  EmptyState,
  Facts,
  PageHeader,
  Pill,
  Row,
  RowList,
  Stat,
} from "./ui";
import { When } from "./When";

const partCount = <T,>(part: Sourced<T[]>, test: (item: T) => boolean = () => true) =>
  part.ok ? part.data.filter(test).length : null;

const phaseCount = (fleet: FleetResponse, phase: string) => {
  const stewards = partCount(fleet.stewards, (steward) => steward.session?.phase === phase);
  const others = partCount(fleet.otherSessions, (session) => session.phase === phase);
  return stewards === null || others === null ? null : stewards + others;
};

export function FleetHeader({ fleet }: { fleet: FleetResponse | null }) {
  const failing = fleet && partCount(fleet.health, (check) => !check.ok);
  const working = fleet && phaseCount(fleet, "working");
  return (
    <PageHeader
      title="Fleet"
      icon="fleet"
      domain="fleet"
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
          <Stat icon="play" value={working} label="Working" tone={working ? "ok" : undefined} />
          <Stat icon="moon" value={fleet && phaseCount(fleet, "idle")} label="Idle" />
          <Stat
            icon="health"
            value={failing}
            label="Failing checks"
            tone={failing === null ? undefined : failing > 0 ? "bad" : "ok"}
          />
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

const startFailed = ({ bindingState, detail }: StewardView) =>
  // bellhop also marks the binding of an ended session as failed
  bindingState === "failed" && detail?.startsWith("start failed") === true;

const stewardRail = (steward: StewardView): RailTone | undefined => {
  const { session, bindingState, reachable } = steward;
  const broken =
    reachable === false || startFailed(steward) || (session && bindingState === "failed");
  return broken ? "bad" : phaseRail(session?.phase);
};

function StewardPills({ steward }: { steward: StewardView }) {
  const { session, bindingState, reachable } = steward;
  const failedStart = startFailed(steward);
  return (
    <>
      {reachable === false ? <Pill tone="bad">Unreachable</Pill> : null}
      {failedStart ? <Pill tone="bad">Start failed</Pill> : null}
      {session && bindingState === "failed" && !failedStart ? (
        <Pill tone="bad">Binding failed</Pill>
      ) : null}
      {session ? (
        <PhasePill phase={session.phase} />
      ) : failedStart ? null : (
        <Pill icon={bindingState === "starting" ? "running" : "pause"}>
          {absentWord(bindingState)}
        </Pill>
      )}
    </>
  );
}

export function StewardRow({ steward, now }: { steward: StewardView; now: number }) {
  const { session } = steward;
  const queued = steward.pending ? ` (${steward.pending} queued)` : "";
  return (
    <Row
      icon="fleet"
      tone={stewardRail(steward)}
      title={steward.name}
      pill={<StewardPills steward={steward} />}
      age={session ? <When at={session.observedAt} now={now} /> : null}
      meta={[
        <Chip key="harness" icon="session">
          {steward.harness ?? "no harness"}
        </Chip>,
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
      <Chip key="place" icon="branch">
        <code className="ui-mono">{text}</code>
      </Chip>
    ) : null;
  return (
    <Row
      icon="session"
      tone={phaseRail(session.phase)}
      title={
        <SessionName name={sessionTitle(session)} startedAt={untitledStart(session)} now={now} />
      }
      pill={<PhasePill phase={session.phase} />}
      age={<When at={session.observedAt} now={now} />}
      meta={
        isUntitled(session)
          ? [code(session.branch)]
          : [
              session.harness,
              code(place),
              <When key="started" before="started " at={session.startedAt} now={now} />,
            ]
      }
    />
  );
}

function Health({ checks }: { checks: HealthCheck[] }) {
  if (checks.length === 0) return <EmptyState tick={false}>No health checks.</EmptyState>;
  return (
    <CheckList items={checks} passes={({ ok }) => ok} word="passing">
      {(check) => (
        <Row
          key={check.name}
          icon="health"
          tone={passRail(check.ok)}
          title={check.name}
          pill={<PassPill ok={check.ok} words={["Passing", "Failing"]} />}
          extra={check.detail}
        />
      )}
    </CheckList>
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
      <Card title="Agents" icon="fleet" domain="fleet" count={partCount(stewards)}>
        <Part part={stewards} now={now}>
          {rows}
        </Part>
      </Card>
    );
  }
  return groups.map((group, index) => (
    <Card
      key={group.name}
      title={group.label}
      icon="users"
      domain="fleet"
      count={group.items.length}
    >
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
      <Card
        title="Other live sessions"
        icon="session"
        domain="fleet"
        count={partCount(fleet.otherSessions)}
      >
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
    <Card title="Health" icon="health" domain="fleet">
      <Part part={health} now={now}>
        {(checks) => <Health checks={checks} />}
      </Part>
    </Card>
  );
}
