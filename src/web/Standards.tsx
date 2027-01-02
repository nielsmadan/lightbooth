import { useState } from "react";
import type {
  Open,
  StandardDef,
  StandardProject,
  StandardResult,
  StandardStatus,
  StandardsResponse,
  StandardsSnapshot,
} from "../shared/api";
import { Part } from "./Part";
import { Banner, Loading, nowOf, useReportFreshness } from "./shell";
import {
  availableKinds,
  filterProjects,
  filterStandards,
  isStaleResult,
  isUnconfigured,
  type ProjectSummary,
  resultFor,
  shortAge,
  sortProjects,
  standardsTotals,
} from "./standardsData";
import { fullTime, unixMs } from "./time";
import {
  Card,
  Disclosure,
  EmptyState,
  Facts,
  Icon,
  type IconName,
  PageHeader,
  Pill,
  Row,
  RowList,
  Stat,
  type Tone,
} from "./ui";
import type { PollState } from "./usePoll";
import { When } from "./When";

export const STANDARDS_MS = 300_000;

interface StatusStyle {
  label: string;
  shortLabel: string;
  icon: IconName;
  tone: Tone;
}

function statusStyle(status: Open<StandardStatus>): StatusStyle {
  switch (status) {
    case "follows":
      return { label: "Follows", shortLabel: "Follows", icon: "check", tone: "ok" };
    case "differs":
      return { label: "Differs", shortLabel: "Differs", icon: "x", tone: "bad" };
    case "exception":
      return { label: "Exception", shortLabel: "Exception", icon: "shield", tone: "info" };
    case "not_applicable":
      return { label: "Doesn't apply", shortLabel: "N/A", icon: "minus", tone: "neutral" };
    case "unchecked":
      return { label: "Never checked", shortLabel: "Unchecked", icon: "unknown", tone: "neutral" };
    default:
      return { label: status, shortLabel: status, icon: "info", tone: "neutral" };
  }
}

function ProblemsList({ problems }: { problems: readonly string[] }) {
  if (problems.length === 0) return null;
  const visible = problems.length > 3 ? problems.slice(0, 2) : problems;
  const hidden = problems.length > 3 ? problems.slice(2) : [];
  return (
    <div className="ui-standards-problems" data-tone="warn" role="status">
      <div className="ui-standards-problems-head">
        <Icon name="alert" size={15} />
        <span>
          {problems.length === 1 ? "1 problem reported" : `${problems.length} problems reported`}
        </span>
      </div>
      <ul className="ui-standards-problems-list">
        {visible.map((problem, index) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: problem lines have no id
          <li key={index}>{problem}</li>
        ))}
      </ul>
      {hidden.length > 0 ? (
        <Disclosure summary={`Show ${hidden.length} more problems`}>
          <ul className="ui-standards-problems-list">
            {hidden.map((problem, index) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: problem lines have no id
              <li key={index}>{problem}</li>
            ))}
          </ul>
        </Disclosure>
      ) : null}
    </div>
  );
}

function SummaryPills({ summary }: { summary: ProjectSummary | null }) {
  if (summary === null) {
    return (
      <Pill tone="neutral" icon="unknown">
        —
      </Pill>
    );
  }
  if (summary.problems === 0) {
    return <Pill tone="ok">All follow</Pill>;
  }
  return (
    <>
      {summary.differs > 0 ? (
        <Pill tone="bad">
          {summary.differs} {summary.differs === 1 ? "differs" : "differ"}
        </Pill>
      ) : null}
      {summary.unchecked > 0 ? (
        <Pill tone="neutral" icon="unknown">
          {summary.unchecked} unchecked
        </Pill>
      ) : null}
      {summary.old > 0 ? (
        <Pill tone="warn" icon="wait">
          {summary.old} old
        </Pill>
      ) : null}
    </>
  );
}

interface SelectedCell {
  project: StandardProject;
  standard: StandardDef;
  result: StandardResult;
}

function CellInspector({
  selected,
  staleAfterDays,
  now,
  onClose,
}: {
  selected: SelectedCell;
  staleAfterDays: number;
  now: number;
  onClose: () => void;
}) {
  const { project, standard, result } = selected;
  const style = statusStyle(result.status);
  const stale = isStaleResult(result, staleAfterDays, now);
  const checkedText =
    result.status === "not_applicable"
      ? "Does not apply"
      : result.checkedAt === null
        ? "Never checked"
        : fullTime(result.checkedAt * 1000);
  return (
    <section className="ui-std-inspector" aria-label="Check details">
      <div className="ui-std-inspector-head">
        <div className="ui-std-inspector-title">
          <span>{project.name}</span>
          <span className="ui-muted">/</span>
          <span>{standard.title}</span>
          <Pill tone={style.tone} icon={style.icon}>
            {style.label}
          </Pill>
          {stale ? (
            <Pill tone="warn" icon="wait">
              Old (&gt;{staleAfterDays} d)
            </Pill>
          ) : null}
          {standard.judged ? <span className="ui-std-judged">Judged</span> : null}
        </div>
        <button type="button" className="ui-button" onClick={onClose}>
          Close
        </button>
      </div>
      <Facts
        items={[
          ["Checked", checkedText],
          ...(result.detail ? ([["Detail", result.detail]] as const) : []),
          ...(result.status === "exception" && result.reason
            ? ([["Reason", result.reason]] as const)
            : []),
          ...(standard.description ? ([["Standard", standard.description]] as const) : []),
        ]}
      />
    </section>
  );
}

function PhoneProjectCard({
  project,
  summary,
  standards,
  staleAfterDays,
  now,
}: {
  project: StandardProject;
  summary: ProjectSummary | null;
  standards: readonly StandardDef[];
  staleAfterDays: number;
  now: number;
}) {
  const entries = standards.map((standard) => {
    const result: StandardResult = resultFor(project, standard.id) ?? {
      standard: standard.id,
      status: "unchecked",
      checkedAt: null,
      detail: null,
      reason: null,
    };
    const stale = isStaleResult(result, staleAfterDays, now);
    const attention = result.status === "differs" || result.status === "unchecked" || stale;
    return { standard, result, stale, attention };
  });
  const notable = entries.filter((entry) => entry.attention);
  const rest = entries.filter((entry) => !entry.attention);
  const restParts =
    summary === null
      ? []
      : [
          summary.follows > 0 ? `${summary.follows} follow` : null,
          summary.exception > 0 ? `${summary.exception} exception` : null,
          summary.notApplicable > 0 ? `${summary.notApplicable} N/A` : null,
        ].filter((part): part is string => part !== null);

  const renderEntry = ({
    standard,
    result,
    stale,
  }: {
    standard: StandardDef;
    result: StandardResult;
    stale: boolean;
  }) => {
    const style = statusStyle(result.status);
    const ageText = result.status === "not_applicable" ? null : shortAge(result.checkedAt, now);
    const checkedFull =
      result.status === "not_applicable" || result.checkedAt === null
        ? null
        : fullTime(result.checkedAt * 1000);
    const hasDetails = Boolean(
      result.detail || result.reason || checkedFull || standard.description,
    );
    return (
      <Row
        key={standard.id}
        icon={style.icon}
        tone={result.status === "differs" ? "bad" : stale ? "warn" : undefined}
        title={standard.title}
        pill={
          <>
            {standard.judged ? <span className="ui-std-judged">Judged</span> : null}
            <Pill tone={style.tone} icon={style.icon}>
              {style.shortLabel}
            </Pill>
            {stale ? (
              <Pill tone="warn" icon="wait">
                Old
              </Pill>
            ) : null}
          </>
        }
        age={ageText}
        meta={[
          result.detail,
          result.status === "exception" && result.reason ? `Reason: ${result.reason}` : null,
        ]}
        details={
          hasDetails ? (
            <Facts
              items={[
                [
                  "Checked",
                  result.status === "not_applicable"
                    ? "Does not apply"
                    : (checkedFull ?? "Never checked"),
                ],
                ...(result.detail ? ([["Detail", result.detail]] as const) : []),
                ...(result.status === "exception" && result.reason
                  ? ([["Reason", result.reason]] as const)
                  : []),
                ...(standard.description ? ([["Standard", standard.description]] as const) : []),
              ]}
            />
          ) : null
        }
      />
    );
  };

  return (
    <Card
      title={project.name}
      icon="repo"
      domain="standards"
      attention={summary !== null && summary.differs > 0}
      footer={
        [project.repo, project.owner]
          .filter((value): value is string => value !== null)
          .join(" · ") || null
      }
    >
      <div className="ui-std-project-summary">
        <SummaryPills summary={summary} />
      </div>
      {notable.length > 0 ? (
        <RowList>{notable.map(renderEntry)}</RowList>
      ) : (
        <EmptyState>All applicable standards follow.</EmptyState>
      )}
      {rest.length > 0 ? (
        <Disclosure summary={restParts.length > 0 ? restParts.join(" · ") : `${rest.length} other`}>
          <RowList>{rest.map(renderEntry)}</RowList>
        </Disclosure>
      ) : null}
    </Card>
  );
}

function StandardsMatrix({
  snapshot,
  now,
  initialKinds = [],
}: {
  snapshot: StandardsSnapshot;
  now: number;
  initialKinds?: readonly string[];
}) {
  const [selectedKinds, setSelectedKinds] = useState<ReadonlySet<string>>(
    () => new Set(initialKinds),
  );
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const kinds = availableKinds(snapshot.projects);
  const visibleProjects = filterProjects(snapshot.projects, selectedKinds);
  const visibleStandards = filterStandards(snapshot.standards, selectedKinds);
  const sorted = sortProjects(
    visibleProjects,
    visibleStandards,
    snapshot.staleAfterDays,
    now,
    selectedKinds.size === 0,
  );

  const toggleKind = (kind: string) => {
    setSelectedKinds((prev) => {
      const next = new Set(prev);
      if (next.has(kind)) next.delete(kind);
      else next.add(kind);
      return next;
    });
  };

  let selectedCell: SelectedCell | null = null;
  if (selectedKey !== null) {
    const sep = selectedKey.indexOf("\0");
    if (sep > 0) {
      const projectName = selectedKey.slice(0, sep);
      const standardId = selectedKey.slice(sep + 1);
      const project = visibleProjects.find((p) => p.name === projectName);
      const standard = visibleStandards.find((s) => s.id === standardId);
      if (project && standard) {
        const result: StandardResult = resultFor(project, standard.id) ?? {
          standard: standard.id,
          status: "unchecked",
          checkedAt: null,
          detail: null,
          reason: null,
        };
        selectedCell = { project, standard, result };
      }
    }
  }

  return (
    <>
      <ProblemsList problems={snapshot.problems} />
      {kinds.length > 0 ? (
        <fieldset className="ui-toolbar ui-filter-group" aria-label="Filter by project kind">
          <div className="ui-filter-bar">
            <button
              type="button"
              className="ui-filter-chip"
              aria-pressed={selectedKinds.size === 0}
              onClick={() => setSelectedKinds(new Set())}
            >
              All projects
            </button>
            {kinds.map((kind) => (
              <button
                key={kind}
                type="button"
                className="ui-filter-chip"
                aria-pressed={selectedKinds.has(kind)}
                onClick={() => toggleKind(kind)}
              >
                {kind}
              </button>
            ))}
          </div>
          {selectedKinds.size > 0 ? (
            <span className="ui-muted">
              Showing {visibleProjects.length} of {snapshot.projects.length} projects ·{" "}
              {visibleStandards.length} of {snapshot.standards.length} standards
            </span>
          ) : null}
        </fieldset>
      ) : null}

      {sorted.length === 0 ? (
        <Card title="Projects" icon="standards" domain="standards">
          <EmptyState tick={false}>No projects match the selected filter.</EmptyState>
        </Card>
      ) : (
        <>
          <div className="ui-standards-desktop">
            <Card title="Projects" icon="standards" domain="standards">
              <div className="ui-table-scroll">
                <table className="ui-standards-table">
                  <thead>
                    <tr>
                      <th scope="col">Project</th>
                      {visibleStandards.map((standard) => (
                        <th key={standard.id} scope="col">
                          <span className="ui-std-head">
                            <button
                              type="button"
                              className="ui-std-head-btn"
                              title={standard.description || undefined}
                              aria-label={
                                standard.description
                                  ? `${standard.title}: ${standard.description}`
                                  : standard.title
                              }
                            >
                              <span>{standard.title}</span>
                              {standard.judged ? (
                                <span className="ui-std-judged" title="Judged by an agent">
                                  Judged
                                </span>
                              ) : null}
                            </button>
                          </span>
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {sorted.map(({ project, summary }) => (
                      <tr key={project.name}>
                        <td>
                          <div className="ui-std-project">
                            <span className="ui-std-project-name">{project.name}</span>
                            {project.repo || project.owner ? (
                              <span className="ui-std-project-meta">
                                {[project.repo, project.owner]
                                  .filter((value): value is string => value !== null)
                                  .join(" · ")}
                              </span>
                            ) : null}
                            <div className="ui-std-project-summary">
                              <SummaryPills summary={summary} />
                            </div>
                          </div>
                        </td>
                        {visibleStandards.map((standard) => {
                          const result: StandardResult = resultFor(project, standard.id) ?? {
                            standard: standard.id,
                            status: "unchecked",
                            checkedAt: null,
                            detail: null,
                            reason: null,
                          };
                          const style = statusStyle(result.status);
                          const stale = isStaleResult(result, snapshot.staleAfterDays, now);
                          const ageText =
                            result.status === "not_applicable"
                              ? null
                              : shortAge(result.checkedAt, now);
                          const cellKey = `${project.name}\0${standard.id}`;
                          const isSelected = selectedKey === cellKey;
                          return (
                            <td key={standard.id}>
                              <button
                                type="button"
                                className="ui-std-cell"
                                data-tone={style.tone}
                                data-status={result.status}
                                data-stale={stale ? "true" : undefined}
                                aria-pressed={isSelected}
                                onClick={() => setSelectedKey(isSelected ? null : cellKey)}
                                onFocus={() => setSelectedKey(cellKey)}
                              >
                                <span className="ui-std-cell-top">
                                  <Icon name={style.icon} size={13} />
                                  <span>{style.shortLabel}</span>
                                </span>
                                {ageText || stale ? (
                                  <span className="ui-std-cell-meta">
                                    {ageText ? <span>{ageText}</span> : null}
                                    {stale ? <span className="ui-std-old">Old</span> : null}
                                  </span>
                                ) : null}
                              </button>
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {selectedCell ? (
                <CellInspector
                  selected={selectedCell}
                  staleAfterDays={snapshot.staleAfterDays}
                  now={now}
                  onClose={() => setSelectedKey(null)}
                />
              ) : null}
              {visibleStandards.length > 0 ? (
                <Disclosure summary={`Standard descriptions (${visibleStandards.length})`}>
                  <ul className="ui-std-defs">
                    {visibleStandards.map((standard) => (
                      <li key={standard.id}>
                        <div className="ui-std-def-head">
                          <span>{standard.title}</span>
                          {standard.judged ? (
                            <span className="ui-std-judged">Judged by agent</span>
                          ) : null}
                          <span className="ui-muted">Applies to: {standard.kinds.join(", ")}</span>
                        </div>
                        {standard.description ? (
                          <span className="ui-muted">{standard.description}</span>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                </Disclosure>
              ) : null}
            </Card>
          </div>

          <div className="ui-standards-phone">
            {sorted.map(({ project, summary }) => (
              <PhoneProjectCard
                key={project.name}
                project={project}
                summary={summary}
                standards={visibleStandards}
                staleAfterDays={snapshot.staleAfterDays}
                now={now}
              />
            ))}
          </div>
        </>
      )}
    </>
  );
}

export function Standards({
  standards,
  now,
  initialKinds,
}: {
  standards: StandardsResponse | null;
  now: number;
  initialKinds?: readonly string[];
}) {
  if (standards === null) {
    return (
      <>
        <PageHeader title="Standards" icon="standards" domain="standards" />
        <Loading name="Standards" icon="standards" domain="standards" />
      </>
    );
  }
  if (standards.off) {
    return (
      <>
        <PageHeader
          title="Standards"
          icon="standards"
          domain="standards"
          summary="Standards view is off"
        />
        <Card title="Standards" icon="standards" domain="standards">
          <EmptyState tick={false}>
            Standards view is off. Set [standards] enabled = true in config.toml to turn it on.
          </EmptyState>
        </Card>
      </>
    );
  }
  const part = standards.standards;
  const snapshot = part.ok ? part.data : null;
  const unconfigured = snapshot !== null && isUnconfigured(snapshot);
  const totals = snapshot !== null && !unconfigured ? standardsTotals(snapshot, now) : null;

  return (
    <>
      <PageHeader
        title="Standards"
        icon="standards"
        domain="standards"
        summary={
          snapshot === null ? undefined : unconfigured ? (
            "Not configured"
          ) : snapshot.checkedAt === null ? (
            "Last complete run: never run"
          ) : (
            <When before="Last complete run " at={unixMs(snapshot.checkedAt)} now={now} />
          )
        }
        stats={
          totals ? (
            <>
              <Stat icon="repo" value={String(totals.totalProjects)} label="Projects" />
              <Stat
                icon={totals.differences > 0 ? "x" : "check"}
                value={String(totals.differences)}
                label="Differences"
                tone={totals.differences > 0 ? "bad" : "ok"}
              />
              {totals.unchecked > 0 ? (
                <Stat icon="unknown" value={String(totals.unchecked)} label="Unchecked" />
              ) : null}
              {totals.old > 0 ? (
                <Stat icon="wait" value={String(totals.old)} label="Old" tone="warn" />
              ) : null}
            </>
          ) : undefined
        }
      />
      <Part part={part} now={now}>
        {(data) =>
          isUnconfigured(data) ? (
            <Card title="Standards" icon="standards" domain="standards">
              <EmptyState tick={false}>
                {data.problems.length > 0
                  ? data.problems.join(" ")
                  : "Standards are not configured."}
              </EmptyState>
            </Card>
          ) : (
            <StandardsMatrix snapshot={data} now={now} initialKinds={initialKinds} />
          )
        }
      </Part>
    </>
  );
}

export function StandardsView({
  standards,
  localNow,
  initialKinds,
}: {
  standards: PollState<StandardsResponse>;
  localNow: number;
  initialKinds?: readonly string[];
}) {
  useReportFreshness(STANDARDS_MS, standards);
  return (
    <>
      <Banner errors={[standards]} localNow={localNow} />
      <Standards
        standards={standards.data}
        now={nowOf(standards, localNow)}
        initialKinds={initialKinds}
      />
    </>
  );
}

export function StandardsHomeSummary({
  standards,
  now,
}: {
  standards: StandardsResponse;
  now: number;
}) {
  if (standards.off) return null;
  return (
    <Part part={standards.standards} now={now}>
      {(data) => {
        if (isUnconfigured(data)) {
          return <EmptyState tick={false}>Standards are not configured.</EmptyState>;
        }
        const totals = standardsTotals(data, now);
        if (totals === null) {
          return (
            <RowList>
              <Row
                icon="standards"
                title="Totals unknown"
                pill={
                  <Pill tone="neutral" icon="unknown">
                    —
                  </Pill>
                }
                meta={[
                  data.checkedAt === null ? (
                    "last run never"
                  ) : (
                    <When key="checked" before="last run " at={unixMs(data.checkedAt)} now={now} />
                  ),
                ]}
              />
            </RowList>
          );
        }
        const diffWord = totals.differences === 1 ? "difference" : "differences";
        const projWord = totals.affectedProjects === 1 ? "project" : "projects";
        const headline =
          totals.differences > 0
            ? `${totals.differences} ${diffWord} in ${totals.affectedProjects} ${projWord}`
            : `All ${totals.totalProjects} projects follow`;
        return (
          <RowList>
            <Row
              icon="standards"
              tone={totals.differences > 0 ? "bad" : totals.old > 0 ? "warn" : "ok"}
              title={headline}
              pill={
                totals.differences > 0 ? (
                  <Pill tone="bad">
                    {totals.differences} {totals.differences === 1 ? "differs" : "differ"}
                  </Pill>
                ) : (
                  <Pill tone="ok">Follows</Pill>
                )
              }
              meta={[
                data.checkedAt === null ? (
                  "last run never"
                ) : (
                  <When key="checked" before="last run " at={unixMs(data.checkedAt)} now={now} />
                ),
                totals.old > 0 ? `${totals.old} old` : null,
                totals.unchecked > 0 ? `${totals.unchecked} unchecked` : null,
              ]}
            />
          </RowList>
        );
      }}
    </Part>
  );
}
