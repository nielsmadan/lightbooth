import type { LimitsResponse, UsageResponse, UsageTotals } from "../shared/api";
import { money, Tokens } from "./amounts";
import { Limits } from "./Limits";
import { usedTone, windowState, worstFirst } from "./limitRows";
import { Part } from "./Part";
import {
  Card,
  CardColumn,
  CardGrid,
  Chip,
  EmptyState,
  Meter,
  PageHeader,
  Pill,
  Row,
  RowList,
  Stat,
  Unknown,
} from "./ui";

const percent = new Intl.NumberFormat("en-US", { style: "percent" });
const shareText = (share: number) => (share > 0 && share < 0.01 ? "<1%" : percent.format(share));
const PARTIAL_HINT = "Some of this usage has no known price, so the real cost may be higher.";

const cost = (value: number | null, partial: boolean): string | null =>
  value === null ? null : money(value, partial);

function PerDay({ days }: { days: UsageTotals["perDay"] }) {
  const peak = Math.max(1, ...days.map((d) => d.tokens));
  if (days.length === 0) return <EmptyState tick={false}>No days recorded.</EmptyState>;
  return (
    <ul className="ui-bars">
      {days.map((d) => (
        <li key={d.day}>
          <span>{d.day}</span>
          <Meter fraction={d.tokens / peak} label={`tokens on ${d.day}`} />
          <span>
            <Tokens value={d.tokens} />
          </span>
        </li>
      ))}
    </ul>
  );
}

function PerHarness({ harnesses }: { harnesses: UsageTotals["perHarness"] }) {
  const all = harnesses.reduce((sum, { tokens }) => sum + tokens, 0);
  if (harnesses.length === 0) return <EmptyState tick={false}>No harness usage.</EmptyState>;
  return (
    <RowList>
      {harnesses.map((h) => (
        <Row
          key={h.harness}
          icon="session"
          title={h.harness}
          pill={
            <>
              {h.costPartial ? (
                <Pill icon="alert" title={PARTIAL_HINT}>
                  Partial cost
                </Pill>
              ) : null}
              <span className="ui-figure">
                {cost(h.cost, h.costPartial) ?? <Unknown hint="Cost not known" />}
              </span>
            </>
          }
          meta={[
            <Chip key="tokens" icon="tokens">
              <span>
                <Tokens value={h.tokens} /> tokens
              </span>
            </Chip>,
            all > 0 ? `${shareText(h.tokens / all)} of all tokens` : null,
          ]}
          extra={
            all > 0 ? (
              <Meter fraction={h.tokens / all} label={`${h.harness} share of tokens`} />
            ) : null
          }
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

export function Usage({ usage, usageNow, limits, limitsNow }: UsageProps) {
  const read = usage?.paused ? null : usage;
  const totals = read?.totals.ok ? read.totals.data : null;
  const summary = totals
    ? `Since ${totals.since.slice(0, 10)}`
    : read
      ? "Totals unavailable"
      : "Subscription limits, tokens and cost";
  const limitsCard = (
    <Card title="Subscription limits" icon="usage" domain="usage">
      {limits ? <Limits limits={limits} now={limitsNow} /> : loading}
    </Card>
  );
  return (
    <>
      <PageHeader
        title="Usage"
        icon="usage"
        domain="usage"
        summary={summary}
        stats={
          <>
            <FullestWindow limits={limits} now={limitsNow} />
            {usage?.paused ? null : (
              <>
                <Stat
                  icon="tokens"
                  value={totals && <Tokens value={totals.tokens} />}
                  label="Tokens"
                />
                <Stat
                  icon="cost"
                  value={totals && cost(totals.cost, totals.costPartial)}
                  label={totals?.costPartial ? "Cost (partial)" : "Cost"}
                />
              </>
            )}
          </>
        }
      />
      <CardGrid>
        <CardColumn span={7}>
          {limitsCard}
          {totals ? (
            <Card
              title="Per harness"
              icon="session"
              domain="usage"
              footer={totals.costPartial ? `Partial cost (+): ${PARTIAL_HINT}` : null}
            >
              <PerHarness harnesses={totals.perHarness} />
            </Card>
          ) : null}
        </CardColumn>
        <CardColumn span={5}>
          {read ? (
            <Card title="Tokens per day" icon="tokens" domain="usage">
              <Part part={read.totals} now={usageNow}>
                {(data) => <PerDay days={data.perDay} />}
              </Part>
            </Card>
          ) : (
            <Card title="Token usage" icon="tokens" domain="usage">
              {usage ? (
                <EmptyState tick={false} icon="pause">
                  Token usage is paused
                </EmptyState>
              ) : (
                loading
              )}
            </Card>
          )}
        </CardColumn>
      </CardGrid>
    </>
  );
}
