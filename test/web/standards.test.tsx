// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, test } from "vitest";
import { Standards, StandardsHomeSummary } from "../../src/web/Standards";
import {
  availableKinds,
  filterProjects,
  filterStandards,
  isStaleResult,
  projectSummary,
  standardsTotals,
} from "../../src/web/standardsData";
import { standardsFor } from "../../src/web/stories/standardsFixtures";

const TIME = "2026-01-01T12:00:00Z";
const NOW = Date.parse(TIME);
const EPOCH = NOW / 1000;

afterEach(cleanup);

function desktopTable(): HTMLElement {
  return screen.getByRole("table");
}

describe("Standards view", () => {
  test("filters by a kind to show exactly matching projects and applicable standards", () => {
    render(<Standards standards={standardsFor("populated", TIME, EPOCH)} now={NOW} />);

    const filterGroup = screen.getByRole("group", { name: "Filter by project kind" });
    expect(within(filterGroup).queryByRole("button", { name: "all" })).toBeNull();
    expect(within(filterGroup).getByRole("button", { name: "All projects" })).toBeTruthy();

    fireEvent.click(within(filterGroup).getByRole("button", { name: "python" }));

    const table = desktopTable();
    const headers = within(table)
      .getAllByRole("columnheader")
      .map((cell) => cell.textContent?.trim());
    expect(headers).toEqual(["Project", "CI", "DocsJudged", "Strict typing"]);

    const rows = within(table).getAllByRole("row").slice(1);
    const projectNames = rows.map((row) => row.querySelector(".ui-std-project-name")?.textContent);
    expect(projectNames).toEqual(["alpha", "delta", "gamma"]);
  });

  test("excludes 'all' from filter chips and supports multiple kinds", () => {
    const response = standardsFor("populated", TIME, EPOCH);
    if (response.off || !response.standards.ok) throw new Error("expected ok fixture");
    const { projects, standards } = response.standards.data;

    expect(availableKinds(projects)).toEqual(["published", "python", "web-ui"]);
    expect(filterProjects(projects, new Set(["web-ui"])).map((p) => p.name)).toEqual([
      "beta",
      "gamma",
    ]);
    expect(filterStandards(standards, new Set(["web-ui"])).map((s) => s.id)).toEqual([
      "example-ci",
      "example-docs",
      "example-a11y",
    ]);
    expect(filterProjects(projects, new Set(["python", "web-ui"])).map((p) => p.name)).toEqual([
      "alpha",
      "beta",
      "gamma",
      "delta",
    ]);
  });

  test("marks results older than stale_after_days as Old", () => {
    const response = standardsFor("old", TIME, EPOCH);
    render(<Standards standards={response} now={NOW} />);

    const table = desktopTable();
    const staleCells = table.querySelectorAll('[data-stale="true"]');
    expect(staleCells.length).toBeGreaterThan(0);
    expect(within(staleCells[0] as HTMLElement).getByText("Old")).toBeTruthy();

    expect(
      isStaleResult(
        {
          standard: "example-ci",
          status: "follows",
          checkedAt: EPOCH - 9 * 86_400,
          detail: null,
          reason: null,
        },
        8,
        NOW,
      ),
    ).toBe(true);
    expect(
      isStaleResult(
        {
          standard: "example-ci",
          status: "follows",
          checkedAt: EPOCH - 7 * 86_400,
          detail: null,
          reason: null,
        },
        8,
        NOW,
      ),
    ).toBe(false);
    expect(
      isStaleResult(
        {
          standard: "example-ci",
          status: "not_applicable",
          checkedAt: EPOCH - 30 * 86_400,
          detail: null,
          reason: null,
        },
        8,
        NOW,
      ),
    ).toBe(false);
  });

  test("shows not_applicable without date and keeps unchecked distinct from not_applicable", () => {
    render(<Standards standards={standardsFor("populated", TIME, EPOCH)} now={NOW} />);

    const table = desktopTable();
    const naCells = table.querySelectorAll('[data-status="not_applicable"]');
    const uncheckedCells = table.querySelectorAll('[data-status="unchecked"]');
    expect(naCells.length).toBeGreaterThan(0);
    expect(uncheckedCells.length).toBeGreaterThan(0);

    for (const cell of naCells) {
      expect(cell.textContent).toBe("N/A");
      expect(cell.querySelector(".ui-std-cell-meta")).toBeNull();
      expect(cell.querySelector('[data-icon="minus"]')).toBeTruthy();
    }
    for (const cell of uncheckedCells) {
      expect(cell.textContent).toBe("Unchecked");
      expect(cell.querySelector('[data-icon="unknown"]')).toBeTruthy();
    }
  });

  test("shows detail, exception reason and absolute check time on cell click", () => {
    render(<Standards standards={standardsFor("populated", TIME, EPOCH)} now={NOW} />);

    const table = desktopTable();
    const exceptionCell = table.querySelector('[data-status="exception"]') as HTMLElement;
    expect(exceptionCell).toBeTruthy();
    fireEvent.click(exceptionCell);

    const inspector = screen.getByRole("region", { name: "Check details" });
    expect(within(inspector).getByText("Exception")).toBeTruthy();
    expect(
      within(inspector).getByText("Internal mirror publishes unsigned tarballs."),
    ).toBeTruthy();
    expect(
      within(inspector).getByText("Signing key rotation pending for next minor release."),
    ).toBeTruthy();
    expect(within(inspector).getByText("Checked")).toBeTruthy();
  });

  test("shows plain EmptyState for no-configuration state", () => {
    render(<Standards standards={standardsFor("unconfigured", TIME, EPOCH)} now={NOW} />);
    expect(screen.getByText("No standards configuration found.")).toBeTruthy();
    expect(screen.queryByRole("table")).toBeNull();
  });

  test("shows off message when [standards] enabled is false", () => {
    render(<Standards standards={standardsFor("off", TIME, EPOCH)} now={NOW} />);
    expect(screen.getByText(/Standards view is off\./)).toBeTruthy();
  });

  test("shows folded SourceError when command fails or schema_version is unsupported", () => {
    render(<Standards standards={standardsFor("source-error", TIME, EPOCH)} now={NOW} />);
    const alert = screen.getByRole("alert");
    expect(within(alert).getByText("slimemold standards --json")).toBeTruthy();
    expect(within(alert).getByText(/unsupported schema_version 2/)).toBeTruthy();
  });

  test("shows never run in header when checked_at is null", () => {
    render(<Standards standards={standardsFor("never-run", TIME, EPOCH)} now={NOW} />);
    expect(screen.getByText("Last complete run: never run")).toBeTruthy();
  });

  test("renders Home summary with differences count and last run", () => {
    render(<StandardsHomeSummary standards={standardsFor("populated", TIME, EPOCH)} now={NOW} />);
    expect(screen.getByText("3 differences in 2 projects")).toBeTruthy();
    expect(screen.getByText("3 differ")).toBeTruthy();
    expect(screen.getByText("last run 2 d ago")).toBeTruthy();
  });

  test("uses plural-aware row summary pills (1 differs vs 2 differ)", () => {
    render(<Standards standards={standardsFor("populated", TIME, EPOCH)} now={NOW} />);
    const table = desktopTable();
    expect(within(table).getByText("2 differ")).toBeTruthy();
    expect(within(table).getByText("1 differs")).toBeTruthy();
  });

  test("uses server stale flag, project totals and top-level totals when present", () => {
    const response = standardsFor("populated", TIME, EPOCH);
    if (response.off || !response.standards.ok) throw new Error("expected ok fixture");
    const snapshot = response.standards.data;
    const first = snapshot.projects[0];
    const firstResult = first?.results[0];
    if (!first || !firstResult) throw new Error("expected project result");

    expect(isStaleResult({ ...firstResult, checkedAt: EPOCH, stale: true }, 8, NOW)).toBe(true);
    expect(
      isStaleResult({ ...firstResult, checkedAt: EPOCH - 30 * 86_400, stale: false }, 8, NOW),
    ).toBe(false);
    expect(
      isStaleResult({ ...firstResult, checkedAt: EPOCH - 30 * 86_400, stale: null }, 8, NOW),
    ).toBe(false);

    const serverProjectTotals = {
      differs: 9,
      follows: 1,
      exception: 0,
      notApplicable: 0,
      unchecked: 4,
      old: 2,
      problems: 15,
    };
    const withServerTotals = {
      ...snapshot,
      projects: [
        { ...first, totals: serverProjectTotals },
        ...snapshot.projects.slice(1).map((p) => ({ ...p, totals: null })),
      ],
      totals: {
        complete: true,
        differs: 12,
        follows: 5,
        exception: 1,
        notApplicable: 0,
        unchecked: 6,
        old: 3,
        problems: 21,
        affectedProjects: 3,
        totalProjects: 7,
      },
    };

    const [firstWithTotals, secondWithTotals] = withServerTotals.projects;
    if (!firstWithTotals || !secondWithTotals) throw new Error("expected two projects");
    expect(projectSummary(firstWithTotals, snapshot.standards, 8, NOW, true)).toEqual(
      serverProjectTotals,
    );
    expect(projectSummary(secondWithTotals, snapshot.standards, 8, NOW, true)).toBeNull();
    expect(standardsTotals(withServerTotals, NOW)).toEqual({
      differences: 12,
      affectedProjects: 3,
      unchecked: 6,
      old: 3,
      totalProjects: 7,
    });

    render(
      <Standards
        standards={{
          ...response,
          standards: { ...response.standards, data: withServerTotals },
        }}
        now={NOW}
      />,
    );
    expect(screen.getByText("12")).toBeTruthy();
    expect(screen.getByText("7")).toBeTruthy();
    const table = desktopTable();
    expect(within(table).getByText("9 differ")).toBeTruthy();
    expect(within(table).getAllByText("—").length).toBeGreaterThan(0);
  });

  test("counts filtered subset from result.stale instead of project totals", () => {
    const response = standardsFor("populated", TIME, EPOCH);
    if (response.off || !response.standards.ok) throw new Error("expected ok fixture");
    const snapshot = response.standards.data;
    const withTotals = {
      ...snapshot,
      projects: snapshot.projects.map((project) => ({
        ...project,
        totals: {
          differs: 99,
          follows: 0,
          exception: 0,
          notApplicable: 0,
          unchecked: 0,
          old: 0,
          problems: 99,
        },
        results: project.results.map((result, index) => ({
          ...result,
          stale: index === 0,
        })),
      })),
    };

    render(
      <Standards
        standards={{
          ...response,
          standards: { ...response.standards, data: withTotals },
        }}
        now={NOW}
      />,
    );
    expect(within(desktopTable()).getAllByText("99 differ").length).toBe(
      withTotals.projects.length,
    );

    const filterGroup = screen.getByRole("group", { name: "Filter by project kind" });
    fireEvent.click(within(filterGroup).getByRole("button", { name: "python" }));
    expect(within(desktopTable()).queryByText("99 differ")).toBeNull();
    expect(within(desktopTable()).getAllByText("1 old").length).toBeGreaterThan(0);
  });

  test("shows unknown totals on Home summary when top-level totals is null", () => {
    const response = standardsFor("populated", TIME, EPOCH);
    if (response.off || !response.standards.ok) throw new Error("expected ok fixture");
    const snapshot = { ...response.standards.data, totals: null };
    expect(standardsTotals(snapshot, NOW)).toBeNull();

    render(
      <StandardsHomeSummary
        standards={{
          ...response,
          standards: { ...response.standards, data: snapshot },
        }}
        now={NOW}
      />,
    );
    expect(screen.getByText("Totals unknown")).toBeTruthy();
    expect(screen.getByText("—")).toBeTruthy();
    expect(screen.queryByText(/All .* projects follow/)).toBeNull();
  });
});
