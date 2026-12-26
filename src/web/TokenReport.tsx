import type { UsageReport } from "../shared/api";
import { compact, Tokens, whole } from "./amounts";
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
  StackedBars,
} from "./ui";
import {
  type AgentUsage,
  type DayUsage,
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

export function DailyTokens({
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
  const peak = Math.max(...usage.days.map(({ parts }) => totalOf(parts)));
  return (
    <>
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

const percent = new Intl.NumberFormat("en-US", { style: "percent" });
const shareText = (share: number) =>
  `${share > 0 && share < 0.01 ? "<1%" : percent.format(share)} of tokens`;

const NOBODY =
  "Sessions that Slime Mold matches to no single agent, such as sub-agents and sessions started by hand.";

function Share({ tokens, all, name }: { tokens: number; all: number; name: string }) {
  return all > 0 ? <Meter fraction={tokens / all} label={`${name}: share of tokens`} /> : null;
}

const figure = (tokens: number) => (
  <span className="ui-figure">
    <Tokens value={tokens} />
  </span>
);

const share = (tokens: number, all: number) => (all > 0 ? shareText(tokens / all) : null);

function projectTexts({ projects }: AgentUsage): string[] {
  const listed = projects
    .slice(0, LISTED_PROJECTS)
    .map(({ name, tokens }) => `${name} ${compact(tokens)}`);
  const more = projects.length - listed.length;
  return more > 0 ? [...listed, `${plural(more, "more project")}`] : listed;
}

export function AgentsCard({ usage }: { usage: PeriodUsage }) {
  const { agents, tokens: all } = usage;
  return (
    <Card
      title="By agent"
      icon="user"
      domain="usage"
      count={usage.countedDays === 0 ? null : agents.filter(({ name }) => name !== null).length}
      footer="Work of dispatched workers counts for the agent that sent them; their projects are named."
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
                pill={figure(agent.tokens)}
                meta={[
                  share(agent.tokens, all),
                  ...(agent.name === null ? [NOBODY] : projectTexts(agent)),
                ]}
                extra={<Share tokens={agent.tokens} all={all} name={name} />}
              />
            );
          })}
        </RowList>
      )}
    </Card>
  );
}

export function ModelsCard({ usage }: { usage: PeriodUsage }) {
  const { models, tokens: all } = usage;
  return (
    <Card title="By model" icon="tokens" domain="usage">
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
                pill={figure(model.tokens)}
                meta={[...model.harnesses.map(harnessLabel), share(model.tokens, all)]}
                extra={<Share tokens={model.tokens} all={all} name={name} />}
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
