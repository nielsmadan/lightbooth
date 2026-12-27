import type { UsageReport } from "../shared/api";
import { Cost, compact, sharePercent, Tokens, whole } from "./amounts";
import { plural } from "./pills";
import { dayText, unixMs } from "./time";
import {
  type Bar,
  Card,
  Disclosure,
  EmptyState,
  Meter,
  Pill,
  Row,
  RowList,
  Segmented,
  ShareBar,
  type ShareSegment,
  type ShareSeries,
  ShareTrend,
  StackedBars,
  type TrendPoint,
} from "./ui";
import {
  type AgentUsage,
  type CostSummary,
  type DayImplementation,
  type DayUsage,
  type GroupUsage,
  groupLabel,
  type HarnessCoverage,
  latestDay,
  offeredPeriods,
  type Period,
  type PeriodUsage,
  TOKEN_PARTS,
  totalOf,
} from "./usageReport";
import { When } from "./When";

const LISTED = 10;
const LISTED_PROJECTS = 3;

const PART_LABELS: Record<(typeof TOKEN_PARTS)[number], string> = {
  cacheRead: "Cache read",
  cacheWrite: "Cache write",
  input: "Input",
  output: "Output",
};

const PERIOD_LABELS: Record<Period, string> = { 1: "Last day", 7: "7 days", 30: "30 days" };

const HARNESS_LABELS: Record<string, string> = {
  antigravity: "Antigravity",
  claude: "Claude Code",
  codex: "Codex",
  pi: "Pi",
};
const harnessLabel = (harness: string) => HARNESS_LABELS[harness] ?? harness;

const NOTE_TEXTS: Record<string, string> = {
  coverage_partial: "Some usage could not be counted, so totals may be too low. See Coverage.",
  attribution_incomplete:
    "Some of Slime Mold's own records could not be read, so more usage than normal is not attributed.",
  prior_report_archived:
    "An earlier report could not be read and was set aside, so older days may be missing.",
};
const UNKNOWN_NOTE = "Slime Mold added a note that this version of Lightbooth does not know.";

const REASON_TEXTS: Record<string, string> = {
  source_unavailable: "Records not available",
  invalid_root: "Records folder not usable",
  unsafe_path: "Records folder not safe to read",
  unsupported_harness: "Harness not readable yet",
  unsupported_format: "Format not readable yet",
  excluded: "Some records left out",
  mixed_or_unknown: "Some records not recognised",
  conflicting_admission: "Some records contradict each other",
  source_changed: "Records changed while being read",
  malformed_record: "Some records damaged",
  incomplete_record: "Some records unfinished",
  missing_session_id: "Some records name no session",
  invalid_timestamp: "Some records have no valid time",
  invalid_usage: "Some figures not valid",
  unallocated_facts: "Some figures belong to no day",
  cumulative_only: "Only running totals recorded",
  incomplete: "Not fully read",
  missing_usage: "Some replies have no figures",
};
const reasonText = (reason: string | null) => REASON_TEXTS[reason ?? ""] ?? "Not fully read";

const EMPTY_STATES = {
  missing: ["Missing", "Slime Mold has no saved token report for the last 30 days."],
  paused: ["Paused", "Token reports are paused in Slime Mold."],
  unconfigured: ["Not set up", "Token reports are not set up in Slime Mold."],
  unreadable: ["Unreadable", "Slime Mold cannot read its token report or the settings for it."],
} as const;

export const periodText = (period: Period, countedDays: number) => {
  if (period === 1) return "on the last day";
  return countedDays < period ? `on ${plural(countedDays, "counted day")}` : `in ${period} days`;
};

export function NoFigures({ status }: { status: UsageReport["status"] }) {
  const [label, text] =
    status === "ok" || status === "stale" ? EMPTY_STATES.missing : EMPTY_STATES[status];
  return (
    <>
      <div className="ui-toolbar">
        <Pill
          tone={status === "unreadable" ? "bad" : "neutral"}
          icon={status === "paused" ? "pause" : undefined}
        >
          {label}
        </Pill>
      </div>
      <EmptyState tick={false}>{text}</EmptyState>
    </>
  );
}

function noteText(code: string, last: string | null): string {
  if (code === "snapshot_stale") {
    const newest = last === null ? "" : ` The newest day is ${dayText(last)}.`;
    return `Yesterday is not in the report yet.${newest}`;
  }
  return NOTE_TEXTS[code] ?? UNKNOWN_NOTE;
}

const GAP_TEXTS = { "no-report": "no report", "no-figures": "no figures" } as const;

function toBar({ day, state, parts }: DayUsage): Bar {
  const label = dayText(day);
  if (state !== "counted") {
    const text = `${label}: ${GAP_TEXTS[state]}`;
    return { id: day, label, values: null, readout: text, description: text };
  }
  const tokens = totalOf(parts);
  return {
    id: day,
    label,
    values: TOKEN_PARTS.map((part) => parts[part]),
    readout: (
      <>
        {label}:{" "}
        <strong>
          <Tokens value={tokens} />
        </strong>{" "}
        tokens
      </>
    ),
    description: `${label}: ${whole(tokens)} tokens`,
  };
}

function NothingListed({ usage }: { usage: PeriodUsage }) {
  return (
    <EmptyState tick={false}>
      {usage.countedDays === 0
        ? "No figures for this period."
        : "No usage recorded in this period."}
    </EmptyState>
  );
}

function DayTable({ days }: { days: DayUsage[] }) {
  return (
    <div className="ui-table-scroll">
      <table className="ui-table">
        <thead>
          <tr>
            <th scope="col">Day</th>
            <th scope="col">Total</th>
            {TOKEN_PARTS.map((part) => (
              <th key={part} scope="col">
                {PART_LABELS[part]}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {days.toReversed().map(({ day, state, parts }) => (
            <tr key={day}>
              <th scope="row">{dayText(day)}</th>
              {state === "counted" ? (
                <>
                  <td>{whole(totalOf(parts))}</td>
                  {TOKEN_PARTS.map((part) => (
                    <td key={part}>{whole(parts[part])}</td>
                  ))}
                </>
              ) : (
                <td colSpan={TOKEN_PARTS.length + 1}>{GAP_TEXTS[state]}</td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const GROUP_SERIES = [1, 2, 3, 4, 5, 6] as const;

function groupSeries(group: string | null, index: number): ShareSeries {
  if (group === null) return "muted";
  return GROUP_SERIES[index % GROUP_SERIES.length] ?? 1;
}

function unpricedNote(cost: CostSummary) {
  if (cost.amount === null || !cost.partial) return null;
  if (cost.unpricedTokens > 0) {
    return (
      <>
        {cost.partialRows ? "At least " : ""}
        <Tokens value={cost.unpricedTokens} /> tokens have no price.
      </>
    );
  }
  return "Some tokens have no price.";
}

function trendTitle(byDay: readonly DayImplementation[]): string {
  const bases = new Set(byDay.flatMap(({ basis }) => (basis === null ? [] : [basis])));
  if (bases.has("cost") && bases.has("tokens")) {
    return "Implementation share by day (cost; tokens where unpriced)";
  }
  if (bases.has("cost")) return "Implementation share by day (cost)";
  if (bases.has("tokens")) return "Implementation share by day (tokens)";
  return "Implementation share by day";
}

function isMixedTrend(byDay: readonly DayImplementation[]): boolean {
  const bases = new Set(byDay.flatMap(({ basis }) => (basis === null ? [] : [basis])));
  return bases.has("cost") && bases.has("tokens");
}

function toTrendPoint(
  { day, state, basis, share, partial }: DayImplementation,
  mixed: boolean,
): TrendPoint {
  const label = dayText(day);
  if (state !== "counted") {
    const text = `${label}: ${GAP_TEXTS[state]}`;
    return { id: day, label, fraction: null, readout: text, description: text };
  }
  if (share === null || basis === null) {
    const text = `${label}: no usage`;
    return { id: day, label, fraction: null, readout: text, description: text };
  }
  const fallback = mixed && basis === "tokens";
  const pct = sharePercent(share);
  const unit = basis === "cost" ? "of spend" : "of tokens";
  const qualifier = fallback ? " (tokens — no prices)" : partial ? " (at least)" : "";
  const description = `${label}: ${pct} ${unit}${qualifier}`;
  return {
    id: day,
    label,
    fraction: share,
    fallback,
    readout: (
      <>
        {label}: <strong>{pct}</strong> {unit}
        {qualifier}
      </>
    ),
    description,
  };
}

function groupSegments(groups: readonly GroupUsage[], usage: PeriodUsage): ShareSegment[] {
  const byCost = usage.cost.amount !== null && usage.cost.amount > 0;
  const total = byCost ? (usage.cost.amount ?? 0) : usage.tokens;
  return groups.map((entry, index) => {
    const raw = byCost ? (entry.cost.amount ?? 0) : entry.tokens;
    const detail = byCost
      ? entry.cost.amount === null
        ? "no price"
        : sharePercent(entry.cost.amount / total)
      : total > 0
        ? sharePercent(entry.tokens / total)
        : "—";
    return {
      id: entry.group ?? "__unattributed__",
      label: groupLabel(entry.group),
      value: raw,
      detail,
      series: groupSeries(entry.group, index),
    };
  });
}

export function ImplementationCard({
  report,
  usage,
  period,
  onPeriod,
  now,
}: {
  report: UsageReport;
  usage: PeriodUsage;
  period: Period;
  onPeriod: (period: Period) => void;
  now: number;
}) {
  const last = latestDay(report);
  const { cost, implementation, hasGroups, groups } = usage;
  const hasCost = cost.amount !== null;
  const note = unpricedNote(cost);
  const segments = hasGroups ? groupSegments(groups, usage) : [];
  const barLabel = segments.map(({ label, detail }) => `${label} ${String(detail)}`).join(", ");
  const sporeCostAmount =
    implementation.cost.amount === null && implementation.tokens === 0
      ? 0
      : implementation.cost.amount;
  const hasDayTrend =
    hasGroups && usage.days.length > 1 && implementation.byDay.some(({ share }) => share !== null);
  const mixedTrend = isMixedTrend(implementation.byDay);

  return (
    <Card title="Implementation" icon="usage" domain="usage">
      <div className="ui-toolbar">
        <Segmented
          label="Period"
          options={offeredPeriods(report).map((value) => ({ value, label: PERIOD_LABELS[value] }))}
          value={period}
          onChange={onPeriod}
        />
        {report.status === "stale" ? (
          <Pill tone="warn" icon="wait">
            Stale
          </Pill>
        ) : null}
        <span className="ui-muted">
          <When before="saved " at={unixMs(report.generatedAt)} now={now} />
          {report.zone === null ? null : ` · days in ${report.zone}`}
        </span>
      </div>
      {report.notes.map((code) => (
        <EmptyState key={code} tick={false} icon="alert">
          {noteText(code, last)}
        </EmptyState>
      ))}
      {usage.countedDays === 0 || usage.tokens === 0 ? (
        <NothingListed usage={usage} />
      ) : !hasGroups ? (
        <div className="ui-headline">
          <div className="ui-headline-figures">
            <div className="ui-headline-primary">
              <span className="ui-headline-number">
                <Tokens value={usage.tokens} />
              </span>
              <span className="ui-headline-label">
                tokens {periodText(period, usage.countedDays)}
              </span>
            </div>
            <div className="ui-headline-secondary">
              {hasCost ? (
                <span>
                  Spend:{" "}
                  <strong>
                    <Cost amount={cost.amount} partial={cost.partial} />
                  </strong>{" "}
                  (estimate at list prices)
                </span>
              ) : (
                <span>Cost: no prices yet</span>
              )}
            </div>
          </div>
          {note ? <p className="ui-muted">{note}</p> : null}
          <EmptyState tick={false}>Group split not available yet.</EmptyState>
        </div>
      ) : (
        <div className="ui-headline">
          <div className="ui-headline-figures">
            {hasCost ? (
              <>
                <div className="ui-headline-primary">
                  <span className="ui-headline-number">
                    {implementation.costShare !== null
                      ? sharePercent(implementation.costShare)
                      : "—"}
                  </span>
                  <span className="ui-headline-label">
                    {implementation.costShare !== null
                      ? `of spend on implementation ${periodText(period, usage.countedDays)} · estimate at list prices`
                      : `implementation spend has no price · estimate at list prices`}
                  </span>
                </div>
                <div className="ui-headline-secondary">
                  <span>
                    Spend:{" "}
                    <strong>
                      <Cost amount={sporeCostAmount} partial={implementation.cost.partial} />
                    </strong>{" "}
                    of{" "}
                    <strong>
                      <Cost amount={cost.amount} partial={cost.partial} />
                    </strong>
                  </span>
                  <span>
                    Tokens:{" "}
                    <strong>
                      {implementation.tokenShare !== null
                        ? sharePercent(implementation.tokenShare)
                        : "—"}
                    </strong>{" "}
                    (<Tokens value={implementation.tokens} /> of <Tokens value={usage.tokens} />)
                  </span>
                </div>
              </>
            ) : (
              <>
                <div className="ui-headline-primary">
                  <span className="ui-headline-number">
                    {implementation.tokenShare !== null
                      ? sharePercent(implementation.tokenShare)
                      : "—"}
                  </span>
                  <span className="ui-headline-label">
                    of tokens on implementation {periodText(period, usage.countedDays)}
                  </span>
                </div>
                <div className="ui-headline-secondary">
                  <span>
                    Tokens:{" "}
                    <strong>
                      <Tokens value={implementation.tokens} />
                    </strong>{" "}
                    of{" "}
                    <strong>
                      <Tokens value={usage.tokens} />
                    </strong>
                  </span>
                  <span>Cost: no prices yet</span>
                </div>
              </>
            )}
          </div>
          {note ? <p className="ui-muted">{note}</p> : null}
          {segments.length > 0 ? <ShareBar label={barLabel} segments={segments} /> : null}
          {hasDayTrend ? (
            <ShareTrend
              title={trendTitle(implementation.byDay)}
              label="Implementation share per day"
              points={implementation.byDay.map((entry) => toTrendPoint(entry, mixedTrend))}
              note={
                mixedTrend ? "Outlined bars show token share on days without prices." : undefined
              }
            />
          ) : null}
        </div>
      )}
    </Card>
  );
}

export function GroupsCard({ usage }: { usage: PeriodUsage }) {
  const { groups, hasGroups, cost, tokens: allTokens } = usage;
  const hasCost = cost.amount !== null && cost.amount > 0;
  return (
    <Card
      title="By group"
      icon="fleet"
      domain="usage"
      count={hasGroups && usage.countedDays > 0 ? groups.length : null}
      footer={
        hasGroups && groups.length > 0
          ? cost.amount !== null
            ? "Estimate at list prices."
            : "No prices yet."
          : undefined
      }
    >
      {usage.countedDays === 0 || usage.tokens === 0 ? (
        <NothingListed usage={usage} />
      ) : !hasGroups ? (
        <EmptyState tick={false}>Group split not available yet.</EmptyState>
      ) : (
        <div className="ui-table-scroll">
          <table className="ui-table">
            <thead>
              <tr>
                <th scope="col">Group</th>
                <th scope="col">Cost</th>
                <th scope="col">Share of cost</th>
                <th scope="col">Tokens</th>
                <th scope="col">Share of tokens</th>
              </tr>
            </thead>
            <tbody>
              {groups.map((entry, index) => (
                <tr key={entry.group ?? "__unattributed__"}>
                  <th scope="row">
                    <span className="ui-swatch" data-series={groupSeries(entry.group, index)}>
                      {groupLabel(entry.group)}
                    </span>
                  </th>
                  <td>
                    <Cost amount={entry.cost.amount} partial={entry.cost.partial} />
                  </td>
                  <td>
                    {hasCost && entry.cost.amount !== null && cost.amount !== null
                      ? sharePercent(entry.cost.amount / cost.amount)
                      : "—"}
                  </td>
                  <td>
                    <Tokens value={entry.tokens} />
                  </td>
                  <td>{allTokens > 0 ? sharePercent(entry.tokens / allTokens) : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

export function DailyTokens({ usage }: { usage: PeriodUsage }) {
  const peak = Math.max(0, ...usage.days.map(({ parts }) => totalOf(parts)));
  return (
    <>
      {usage.countedDays === 0 ? (
        <NothingListed usage={usage} />
      ) : (
        <StackedBars
          label="Tokens per day"
          series={TOKEN_PARTS.map((part) => ({
            label: PART_LABELS[part],
            total: <Tokens value={usage.parts[part]} />,
          }))}
          bars={usage.days.map(toBar)}
          peakLabel={compact(peak)}
        />
      )}
      {usage.countedDays > 0 && usage.countedDays < usage.days.length ? (
        <p className="ui-muted">Hatched days have no report or no figures.</p>
      ) : null}
      <Disclosure summary="Exact figures per day">
        <DayTable days={usage.days} />
      </Disclosure>
    </>
  );
}

const shareText = (share: number) => `${sharePercent(share)} of tokens`;
const spendShareText = (share: number) => `${sharePercent(share)} of spend`;

const NOBODY =
  "Sessions that Slime Mold matches to no single agent, such as sub-agents and sessions started by hand.";

function Share({
  tokens,
  all,
  cost,
  allCost,
  name,
}: {
  tokens: number;
  all: number;
  cost: CostSummary;
  allCost: CostSummary;
  name: string;
}) {
  if (allCost.amount !== null) {
    return allCost.amount > 0 && cost.amount !== null ? (
      <Meter fraction={cost.amount / allCost.amount} label={`${name}: share of spend`} />
    ) : null;
  }
  return all > 0 ? <Meter fraction={tokens / all} label={`${name}: share of tokens`} /> : null;
}

const figure = (tokens: number, cost: CostSummary, showCost: boolean) =>
  showCost ? (
    <span className="ui-figures">
      <span className="ui-figure">
        <Cost amount={cost.amount} partial={cost.partial} />
      </span>
      <span className="ui-muted">
        <Tokens value={tokens} />
      </span>
    </span>
  ) : (
    <span className="ui-figure">
      <Tokens value={tokens} />
    </span>
  );

const share = (tokens: number, all: number) => (all > 0 ? shareText(tokens / all) : null);
const spendShare = (cost: CostSummary, allCost: CostSummary) =>
  allCost.amount !== null && allCost.amount > 0 && cost.amount !== null
    ? spendShareText(cost.amount / allCost.amount)
    : null;

function projectTexts({ projects }: AgentUsage): string[] {
  const listed = projects
    .slice(0, LISTED_PROJECTS)
    .map(({ name, tokens }) => `${name} ${compact(tokens)}`);
  const more = projects.length - listed.length;
  return more > 0 ? [...listed, `${plural(more, "more project")}`] : listed;
}

export function AgentsCard({ usage }: { usage: PeriodUsage }) {
  const { agents, tokens: all, cost: allCost } = usage;
  const showCost = allCost.amount !== null;
  const footer = showCost
    ? "Work of dispatched workers counts for the agent that sent them; their projects are named. Estimate at list prices."
    : "Work of dispatched workers counts for the agent that sent them; their projects are named.";
  return (
    <Card
      title="By agent"
      icon="user"
      domain="usage"
      count={usage.countedDays === 0 ? null : agents.filter(({ name }) => name !== null).length}
      footer={footer}
    >
      {agents.length === 0 ? (
        <NothingListed usage={usage} />
      ) : (
        <RowList limit={LISTED}>
          {agents.map((agent) => {
            const name = agent.name ?? "Not attributed";
            return (
              <Row
                key={agent.name ?? ""}
                icon={agent.name === null ? "info" : "user"}
                title={name}
                pill={figure(agent.tokens, agent.cost, showCost)}
                meta={[
                  showCost ? spendShare(agent.cost, allCost) : null,
                  share(agent.tokens, all),
                  ...(agent.name === null ? [NOBODY] : projectTexts(agent)),
                ]}
                extra={
                  <Share
                    tokens={agent.tokens}
                    all={all}
                    cost={agent.cost}
                    allCost={allCost}
                    name={name}
                  />
                }
              />
            );
          })}
        </RowList>
      )}
    </Card>
  );
}

export function ModelsCard({ usage }: { usage: PeriodUsage }) {
  const { models, tokens: all, cost: allCost } = usage;
  const showCost = allCost.amount !== null;
  return (
    <Card
      title="By model"
      icon="tokens"
      domain="usage"
      footer={showCost && models.length > 0 ? "Estimate at list prices." : undefined}
    >
      {models.length === 0 ? (
        <NothingListed usage={usage} />
      ) : (
        <RowList limit={LISTED}>
          {models.map((model) => {
            const name = model.name ?? "Unknown model";
            return (
              <Row
                key={model.name ?? ""}
                icon="tokens"
                title={name}
                pill={figure(model.tokens, model.cost, showCost)}
                meta={[
                  ...model.harnesses.map(harnessLabel),
                  showCost ? spendShare(model.cost, allCost) : null,
                  share(model.tokens, all),
                ]}
                extra={
                  <Share
                    tokens={model.tokens}
                    all={all}
                    cost={model.cost}
                    allCost={allCost}
                    name={name}
                  />
                }
              />
            );
          })}
        </RowList>
      )}
    </Card>
  );
}

function excludedText({ excluded, days }: HarnessCoverage): string | null {
  if (excluded === null) return "some sessions left out";
  if (excluded === 0) return null;
  return days === 1
    ? `${plural(excluded, "session")} left out`
    : `up to ${plural(excluded, "session")} a day left out`;
}

export function CoverageCard({ coverage }: { coverage: HarnessCoverage[] }) {
  return (
    <Card title="Coverage" icon="health" domain="usage">
      {coverage.length === 0 ? (
        <EmptyState tick={false}>The report does not say what it covers.</EmptyState>
      ) : (
        <RowList>
          {coverage.map((entry) => (
            <Row
              key={entry.harness}
              icon="session"
              tone={entry.complete ? undefined : "warn"}
              title={harnessLabel(entry.harness)}
              pill={
                <Pill tone={entry.complete ? "ok" : "warn"}>
                  {entry.complete ? "Complete" : reasonText(entry.reason)}
                </Pill>
              }
              meta={[
                entry.complete || entry.days === 1
                  ? null
                  : `${entry.incompleteDays} of ${plural(entry.days, "day")} affected`,
                excludedText(entry),
              ]}
            />
          ))}
        </RowList>
      )}
    </Card>
  );
}
