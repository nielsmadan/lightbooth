import { useState } from "react";
import type { LimitsResponse, UsageResponse, WorkResponse } from "../shared/api";
import { Cost, Tokens } from "./amounts";
import { Limits, WeeklyPace } from "./Limits";
import { usedTone, windowState, worstFirst } from "./limitRows";
import { Part } from "./Part";
import {
  AgentsCard,
  CoverageCard,
  DailyTokens,
  GroupsCard,
  ImplementationCard,
  ModelsCard,
  NoFigures,
  periodText,
} from "./TokenReport";
import { Card, CardColumn, CardGrid, EmptyState, PageHeader, Stat } from "./ui";
import { hasFigures, offeredPeriods, type Period, periodUsage, shownPeriod } from "./usageReport";

interface UsageProps {
  usage: UsageResponse | null;
  usageNow: number;
  limits: LimitsResponse | null;
  limitsNow: number;
  work?: WorkResponse | null;
  workNow?: number;
}

const loading = (
  <EmptyState tick={false} icon="running">
    Loading...
  </EmptyState>
);

function FullestWindow({ limits, now }: { limits: LimitsResponse | null; now: number }) {
  if (!limits || limits.off) return null;
  const fullest = limits.limits.ok
    ? worstFirst(limits.limits.data, now).find(
        ({ window }) => windowState(window, now) === "current",
      )
    : undefined;
  const percent = fullest?.window.usedPercent ?? null;
  return (
    <Stat
      icon="usage"
      value={percent === null ? null : `${Math.round(percent)}%`}
      label={fullest ? `${fullest.account.label} · ${fullest.window.label} used` : "Fullest limit"}
      tone={percent === null ? undefined : usedTone(Math.round(percent))}
    />
  );
}

export function Usage({
  usage,
  usageNow,
  limits,
  limitsNow,
  work = null,
  workNow = limitsNow,
}: UsageProps) {
  const [wanted, setWanted] = useState<Period>(7);
  const part = usage === null || usage.off ? null : usage.report;
  const report = part?.ok && hasFigures(part.data) ? part.data : null;
  const period = report ? shownPeriod(offeredPeriods(report), wanted) : 1;
  const shown = report ? periodUsage(report, period) : null;
  const limitsCard = (
    <Card title="Subscription limits" icon="usage" domain="usage">
      {limits ? <Limits limits={limits} now={limitsNow} /> : loading}
      <WeeklyPace work={work} now={workNow} />
    </Card>
  );
  const tokensCard = (
    <Card title="Daily tokens" icon="tokens" domain="usage">
      {part ? (
        <Part part={part} now={usageNow}>
          {(data) =>
            report && shown ? <DailyTokens usage={shown} /> : <NoFigures status={data.status} />
          }
        </Part>
      ) : usage?.off ? (
        <EmptyState tick={false}>Token usage is off</EmptyState>
      ) : (
        loading
      )}
    </Card>
  );
  return (
    <>
      <PageHeader
        title="Usage"
        icon="usage"
        domain="usage"
        summary="Subscription limits, implementation share, and tokens per day, agent and model"
        stats={
          <>
            <FullestWindow limits={limits} now={limitsNow} />
            {shown && shown.countedDays > 0 && shown.cost.amount !== null ? (
              <Stat
                icon="usage"
                value={<Cost amount={shown.cost.amount} partial={shown.cost.partial} />}
                label={`Spend ${periodText(period, shown.countedDays)}`}
              />
            ) : null}
            {usage?.off ? null : (
              <Stat
                icon="tokens"
                value={shown && shown.countedDays > 0 ? <Tokens value={shown.tokens} /> : null}
                label={shown ? `Tokens ${periodText(period, shown.countedDays)}` : "Tokens"}
              />
            )}
          </>
        }
      />
      {report && shown ? (
        <CardGrid>
          <ImplementationCard
            report={report}
            usage={shown}
            period={period}
            onPeriod={setWanted}
            now={usageNow}
          />
          <GroupsCard usage={shown} />
          {tokensCard}
          <CardColumn span={7}>
            <AgentsCard usage={shown} />
            <CoverageCard coverage={shown.coverage} />
          </CardColumn>
          <CardColumn span={5}>
            {limitsCard}
            <ModelsCard usage={shown} />
          </CardColumn>
        </CardGrid>
      ) : (
        <CardGrid>
          <CardColumn span={7}>{limitsCard}</CardColumn>
          <CardColumn span={5}>{tokensCard}</CardColumn>
        </CardGrid>
      )}
    </>
  );
}
