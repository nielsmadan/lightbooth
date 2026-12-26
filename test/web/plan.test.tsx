// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, expect, test } from "vitest";
import { Status } from "../../src/web/Status";
import { fixtureClient } from "../../src/web/stories/fixtures";
import { groupPlan, hasPlanData, Plan, type PlanTask } from "../../src/web/ui";

afterEach(cleanup);

const makeTask = (key: string, title: string, overrides: Partial<PlanTask> = {}): PlanTask => ({
  key,
  title,
  state: "ready",
  phase: "ready",
  step: null,
  project: "alpha",
  waitsFor: null,
  ...overrides,
});

test("groups Now by phase regardless of step, orders Next and Later ascending, and folds null steps", () => {
  const tasks: PlanTask[] = [
    makeTask("A-1", "Later step", { step: 3 }),
    makeTask("A-2", "In progress with high step", {
      phase: "in_progress",
      state: "doing",
      step: 4,
    }),
    makeTask("A-3", "Next parallel 1", { step: 1 }),
    makeTask("A-4", "Next parallel 2", { step: 1 }),
    makeTask("A-5", "In progress with null step", {
      phase: "in_progress",
      state: "doing",
      step: null,
    }),
    makeTask("A-6", "Unplanned ready", { step: null }),
    makeTask("A-7", "Mid step", { step: 2 }),
  ];
  const groups = groupPlan(tasks);
  expect(groups.now.map((t) => t.key)).toEqual(["A-2", "A-5"]);
  expect(groups.next?.step).toBe(1);
  expect(groups.next?.tasks.map((t) => t.key)).toEqual(["A-3", "A-4"]);
  expect(groups.later.map((g) => [g.step, g.tasks.map((t) => t.key)])).toEqual([
    [2, ["A-7"]],
    [3, ["A-1"]],
  ]);
  expect(groups.notPlanned.map((t) => t.key)).toEqual(["A-6"]);
  expect(groups.noPlan).toBe(false);
});

test("renders parallel steps side by side, waits_for with state, and folded Not planned", () => {
  const tasks: PlanTask[] = [
    makeTask("AL-1", "Ship parser", { phase: "in_progress", state: "doing", step: 1 }),
    makeTask("AL-2", "Build grid", { step: 2 }),
    makeTask("AL-3", "Show prereqs", {
      step: 2,
      waitsFor: [{ key: "AL-1", title: "Ship parser", state: "doing" }],
    }),
    makeTask("AL-4", "Add Projects tab", { step: 3 }),
    makeTask("AL-5", "Unscheduled cleanup", { step: null }),
  ];
  render(<Plan tasks={tasks} available />);

  const nowBand = screen.getByRole("region", { name: "Now" });
  expect(within(nowBand).getByText("Ship parser")).toBeTruthy();

  const nextBand = screen.getByRole("region", { name: "Next (step 2)" });
  expect(within(nextBand).getByText("2 in parallel")).toBeTruthy();
  expect(nextBand.querySelector(".ui-plan-grid")?.hasAttribute("data-parallel")).toBe(true);
  expect(within(nextBand).getByText("Waits for")).toBeTruthy();
  expect(within(nextBand).getByText("AL-1")).toBeTruthy();
  expect(within(nextBand).getByText("doing")).toBeTruthy();

  const laterBand = screen.getByRole("region", { name: "Later (step 3)" });
  expect(within(laterBand).getByText("Add Projects tab")).toBeTruthy();

  const disclosure = screen.getByText("Not planned").closest("details");
  if (!disclosure) throw new Error("missing Not planned disclosure");
  expect(disclosure.open).toBe(false);
  expect(within(disclosure).getByText("Unscheduled cleanup")).toBeTruthy();
});

test("marks a lead with open tasks and no step as No plan", () => {
  const tasks: PlanTask[] = [
    makeTask("BT-1", "Unplanned task", { step: null }),
    makeTask("BT-2", "In progress without step", {
      phase: "in_progress",
      state: "doing",
      step: null,
    }),
  ];
  render(<Plan tasks={tasks} available />);
  expect(screen.getByText("No plan")).toBeTruthy();
  expect(screen.getByText("Open tasks have no step assigned")).toBeTruthy();
});

test("treats missing plan fields as not available, never as No plan or error", () => {
  const oldWork = {
    projects: null,
    owners: [{ tasks: [{ step: undefined, waitsFor: undefined }] }],
    unowned: { tasks: [] },
  };
  expect(hasPlanData(oldWork)).toBe(false);
  render(<Plan tasks={[makeTask("EX-1", "Legacy task", { step: undefined })]} available={false} />);
  expect(screen.getByText("Plans are not available yet")).toBeTruthy();
  expect(screen.queryByText("No plan")).toBeNull();
});

test("Status shows compact plan on owner rows without opening details and full plan inside details", async () => {
  const response = await fixtureClient("plans").work(new AbortController().signal);
  if (!response.work.ok) throw new Error("missing fixture");
  render(<Status work={response.work.data} now={Date.parse(response.serverTime)} />);

  const leadsRegion = within(screen.getByRole("region", { name: "Leads" }));
  const summaries = leadsRegion.getAllByRole("listitem").map((li) => li.querySelector("summary"));
  const leadASummary = summaries.find((el) => el?.textContent?.includes("example-lead-a"));
  const leadBSummary = summaries.find((el) => el?.textContent?.includes("example-lead-b"));
  expect(leadASummary?.textContent).toContain("Ship parser extension");
  expect(leadASummary?.textContent).toContain("Add parallel step layout");
  expect(leadASummary?.textContent).toContain("Render prerequisite badges");
  expect(leadASummary?.querySelector(".ui-plan-compact-grid[data-parallel]")).toBeTruthy();
  expect(leadBSummary?.textContent).toContain("No plan");
});

test("Status shows plans not available yet for older Slime Mold without marking No plan", async () => {
  const response = await fixtureClient("populated").work(new AbortController().signal);
  if (!response.work.ok) throw new Error("missing fixture");
  render(<Status work={response.work.data} now={Date.parse(response.serverTime)} />);
  expect(screen.getAllByText("Plans are not available yet").length).toBeGreaterThan(0);
  expect(screen.queryByText("No plan")).toBeNull();
});
