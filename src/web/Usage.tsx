import type { LimitsResponse, UsageResponse, UsageTotals } from "../shared/api";
import { Limits } from "./Limits";
import { Part } from "./Part";
import {
  Card,
  CardColumn,
  CardGrid,
  EmptyState,
  Meter,
  PageHeader,
  Pill,
  Row,
  RowList,
  Stat,
} from "./ui";

const number = new Intl.NumberFormat("en-US");

function cost(value: number | null, partial: boolean): string | null {
  return value === null ? null : `$${value.toFixed(2)}${partial ? "+" : ""}`;
}

function PerDay({ days }: { days: UsageTotals["perDay"] }) {
  const peak = Math.max(1, ...days.map((d) => d.tokens));
  if (days.length === 0) return <EmptyState tick={false}>No days recorded.</EmptyState>;
  return (
    <ul className="ui-bars">
      {days.map((d) => (
        <li key={d.day}>
          <span>{d.day}</span>
          <Meter fraction={d.tokens / peak} label={`tokens on ${d.day}`} />
          <span>{number.format(d.tokens)}</span>
        </li>
      ))}
    </ul>
  );
}

function PerHarness({ harnesses }: { harnesses: UsageTotals["perHarness"] }) {
  if (harnesses.length === 0) return <EmptyState tick={false}>No harness usage.</EmptyState>;
  return (
    <RowList>
      {harnesses.map((h) => (
        <Row
          key={h.harness}
          title={h.harness}
          pill={h.costPartial ? <Pill>Partial cost</Pill> : null}
          meta={[`${number.format(h.tokens)} tokens`, cost(h.cost, h.costPartial) ?? "cost —"]}
        />
      ))}
    </RowList>
  );
}

interface UsageProps {
  usage: UsageResponse | null;
  usageNow: number;
  limits: LimitsResponse | null;
  limitsNow: number;
}

const loading = <EmptyState tick={false}>Loading...</EmptyState>;

export function Usage({ usage, usageNow, limits, limitsNow }: UsageProps) {
  const read = usage?.paused ? null : usage;
  const totals = read?.totals.ok ? read.totals.data : null;
  const summary = totals
    ? `Since ${totals.since.slice(0, 10)}`
    : read
      ? "Totals unavailable"
      : "Subscription limits, tokens and cost";
  const limitsCard = (
    <Card title="Subscription limits">
      {limits ? <Limits limits={limits} now={limitsNow} /> : loading}
    </Card>
  );
  return (
    <>
      <PageHeader
        title="Usage"
        summary={summary}
        stats={
          usage?.paused ? undefined : (
            <>
              <Stat value={totals && number.format(totals.tokens)} label="Tokens" />
              <Stat
                value={totals && cost(totals.cost, totals.costPartial)}
                label={totals?.costPartial ? "Cost (partial)" : "Cost"}
              />
            </>
          )
        }
      />
      <CardGrid>
        <CardColumn span={7}>
          {limitsCard}
          {totals ? (
            <Card title="Per harness">
              <PerHarness harnesses={totals.perHarness} />
            </Card>
          ) : null}
        </CardColumn>
        {read ? (
          <Card title="Tokens per day" span={5}>
            <Part part={read.totals} now={usageNow}>
              {(data) => <PerDay days={data.perDay} />}
            </Part>
          </Card>
        ) : (
          <Card title="Token usage" span={5}>
            {usage ? <EmptyState tick={false}>Token usage is paused</EmptyState> : loading}
          </Card>
        )}
      </CardGrid>
    </>
  );
}
