import type { QuotaWindow, UsageResponse, UsageTotals } from "../shared/api";
import { Part } from "./Part";
import { clockTime, until } from "./time";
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

const quotaTone = (percent: number) => (percent >= 90 ? "bad" : percent >= 75 ? "warn" : undefined);

function Quotas({ quotas, now }: { quotas: QuotaWindow[]; now: number }) {
  if (quotas.length === 0) return <EmptyState tick={false}>No quota windows.</EmptyState>;
  return (
    <RowList>
      {quotas.map((q) => (
        <Row
          key={`${q.harness}/${q.window}`}
          title={`${q.harness} ${q.window}`}
          pill={<Pill tone={quotaTone(q.usedPercent)}>{Math.round(q.usedPercent)}%</Pill>}
          age={<span title={clockTime(q.resetsAt)}>resets {until(q.resetsAt, now)}</span>}
          extra={
            <Meter
              fraction={q.usedPercent / 100}
              label={`${q.harness} ${q.window} used`}
              tone={quotaTone(q.usedPercent)}
            />
          }
        />
      ))}
    </RowList>
  );
}

export function Usage({ usage, now }: { usage: UsageResponse; now: number }) {
  if (usage.paused) {
    return (
      <>
        <PageHeader title="Usage" summary="Tokens, cost and quotas" />
        <Card title="Usage readings">
          <EmptyState tick={false}>Usage is paused</EmptyState>
        </Card>
      </>
    );
  }
  const totals = usage.totals.ok ? usage.totals.data : null;
  return (
    <>
      <PageHeader
        title="Usage"
        summary={totals ? `Since ${totals.since.slice(0, 10)}` : "Totals unavailable"}
        stats={
          <>
            <Stat value={totals && number.format(totals.tokens)} label="Tokens" />
            <Stat
              value={totals && cost(totals.cost, totals.costPartial)}
              label={totals?.costPartial ? "Cost (partial)" : "Cost"}
            />
          </>
        }
      />
      <CardGrid>
        <CardColumn span={5}>
          <Card title="Quotas">
            <Part part={usage.quotas} now={now}>
              {(quotas) => <Quotas quotas={quotas} now={now} />}
            </Part>
          </Card>
          {totals ? (
            <Card title="Per harness">
              <PerHarness harnesses={totals.perHarness} />
            </Card>
          ) : null}
        </CardColumn>
        <Card title="Tokens per day" span={7}>
          <Part part={usage.totals} now={now}>
            {(data) => <PerDay days={data.perDay} />}
          </Part>
        </Card>
      </CardGrid>
    </>
  );
}
