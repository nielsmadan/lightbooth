// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, expect, test } from "vitest";
import { viewOf } from "../../src/web/App";
import { Status, totalWaiting } from "../../src/web/Status";
import { fixtureClient } from "../../src/web/stories/fixtures";

afterEach(cleanup);
const stat = (label: string) =>
  screen.getByText(label, { selector: ".ui-stat-label" }).previousElementSibling?.textContent;
const region = (name: string) => within(screen.getByRole("region", { name }));
const cardNames = () =>
  screen.getAllByRole("region").map((card) => card.querySelector("h2 > span")?.textContent);

test("routes the status hash", () => {
  expect(viewOf("#status")).toBe("status");
});
test("shows numeric PR-only total when tasks are unconfigured and unknown when counts are unreadable", async () => {
  const response = await fixtureClient("unconfigured").work(new AbortController().signal);
  if (!response.work.ok) throw new Error("missing fixture");
  const work = response.work.data;
  expect(totalWaiting(work)).toBe(1);
  const { rerender } = render(<Status work={work} now={Date.parse(response.serverTime)} />);
  expect(region("Sources").getByText("Not configured")).toBeTruthy();
  expect(stat("Waiting for you")).toBe("1");
  expect(stat("Blocked")).toBe("—Not known");
  work.sources.tasks = { status: "unreadable", readAt: null };
  expect(totalWaiting(work)).toBeNull();
  rerender(<Status work={work} now={Date.parse(response.serverTime)} />);
  expect(stat("Waiting for you")).toBe("—Some counts could not be read");
  expect(region("Sources").getByText("Unreadable")).toBeTruthy();
  expect(screen.getAllByText(/tasks unreadable/).length).toBeGreaterThan(0);
});
test("orders attention first within groups and leaves unassigned last", async () => {
  const response = await fixtureClient("populated").work(new AbortController().signal);
  if (!response.work.ok) throw new Error("missing fixture");
  const work = response.work.data;
  const owner = work.owners[0]!;
  work.owners = [
    { ...owner, name: "example-quiet", counts: { ...owner.counts, forMaintainer: 0 } },
    { ...owner, name: "example-priority" },
    { ...owner, name: "example-lead", group: "leads" },
  ];
  render(<Status work={work} now={Date.parse(response.serverTime)} />);
  expect(
    [
      ...screen.getByRole("region", { name: "Stewards" }).querySelectorAll("summary .ui-row-title"),
    ].map((title) => title.textContent),
  ).toEqual(["example-priority", "example-quiet"]);
  expect(cardNames()).toEqual(["Stewards", "Leads", "Unassigned", "Sources"]);
});

test("refresh replaces tasks even when display keys repeat", async () => {
  const response = await fixtureClient("populated").work(new AbortController().signal);
  if (!response.work.ok) throw new Error("missing fixture");
  const work = response.work.data;
  const owner = work.owners[0];
  const task = owner?.tasks[0];
  if (!owner || !task) throw new Error("missing task");
  owner.tasks = [
    { ...task, title: "First" },
    { ...task, title: "Second" },
  ];
  const { rerender } = render(<Status work={work} now={Date.parse(response.serverTime)} />);
  owner.tasks = [
    { ...task, key: "OTHER", title: "New" },
    { ...task, title: "Second" },
  ];
  rerender(<Status work={work} now={Date.parse(response.serverTime)} />);
  const list = region("Stewards")
    .getByRole("heading", { name: /^Tasks/ })
    .parentElement?.querySelector("ul");
  expect(list?.textContent).toContain("New");
  expect(list?.textContent).toContain("Second");
  expect(list?.textContent).not.toContain("First");
});

test("an unknown merge actor is not marked as your responsibility", async () => {
  const response = await fixtureClient("populated").work(new AbortController().signal);
  if (!response.work.ok) throw new Error("missing fixture");
  const pull = response.work.data.owners[0]?.pulls[0];
  if (!pull) throw new Error("missing pull");
  pull.waitingFor = { kind: "merge", who: null };
  render(<Status work={response.work.data} now={Date.parse(response.serverTime)} />);
  expect(screen.getAllByText("Ready to merge · unknown")[0]?.dataset.tone).toBe("ok");
});

test("unconfigured tasks leave other counts visible and unassigned unknown", async () => {
  const response = await fixtureClient("unconfigured").work(new AbortController().signal);
  if (!response.work.ok) throw new Error("missing fixture");
  render(<Status work={response.work.data} now={Date.parse(response.serverTime)} />);
  expect(screen.getByText(/from pull requests only, tasks not configured/)).toBeTruthy();
  const meta = screen.getByRole("region", { name: "Stewards" }).querySelector(".ui-row-meta");
  expect([...(meta?.children ?? [])].map((item) => item.textContent)).toEqual([
    "tasks not configured",
    "1 waiting for you",
    "1 open PR",
    "1 running spore",
  ]);
  expect(region("Unassigned").getByText("Tasks not configured")).toBeTruthy();
});
test("an empty owner says nothing open and unused groups are hidden", async () => {
  const response = await fixtureClient("empty").work(new AbortController().signal);
  if (!response.work.ok) throw new Error("missing fixture");
  render(<Status work={response.work.data} now={Date.parse(response.serverTime)} />);
  expect(screen.getByText("Nothing open")).toBeTruthy();
  expect(region("Stewards").getByText("no open work")).toBeTruthy();
  expect(cardNames()).toEqual(["Stewards", "Unassigned", "Sources"]);
});

test("unreadable counts stay visible as unknown instead of reading as no open work", async () => {
  const response = await fixtureClient("partial").work(new AbortController().signal);
  if (!response.work.ok) throw new Error("missing fixture");
  render(<Status work={response.work.data} now={Date.parse(response.serverTime)} />);
  const meta = screen.getByRole("region", { name: "Stewards" }).querySelector(".ui-row-meta");
  expect([...(meta?.children ?? [])].map((item) => item.textContent)).toEqual([
    "tasks unreadable",
    "— waiting for you",
    "— open PRs",
    "1 running spore",
  ]);
});

test("no unassigned tasks reads as empty and an unknown number does not", async () => {
  const response = await fixtureClient("populated").work(new AbortController().signal);
  if (!response.work.ok) throw new Error("missing fixture");
  const work = response.work.data;
  work.unowned = { ...work.unowned, count: 0, tasks: [] };
  const { rerender } = render(<Status work={work} now={Date.parse(response.serverTime)} />);
  expect(region("Unassigned").getByText("No unassigned tasks")).toBeTruthy();
  work.unowned = { ...work.unowned, count: null };
  rerender(<Status work={work} now={Date.parse(response.serverTime)} />);
  expect(region("Unassigned").getByText("showing 0 of —")).toBeTruthy();
});

test("a long task list keeps every task waiting for you in view", async () => {
  const response = await fixtureClient("populated").work(new AbortController().signal);
  if (!response.work.ok) throw new Error("missing fixture");
  const work = response.work.data;
  const [task] = work.unowned.tasks;
  if (!task) throw new Error("missing fixture");
  const tasks = Array.from({ length: 20 }, (_, index) => ({
    ...task,
    title: `Task ${index + 1}`,
    forMaintainer: index === 13,
  }));
  work.unowned = { ...work.unowned, count: 20, tasks };
  render(<Status work={work} now={Date.parse(response.serverTime)} />);
  expect(region("Unassigned").getByText("Task 14")).toBeTruthy();
  expect(region("Unassigned").getByRole("button", { name: "Show 6 more" })).toBeTruthy();
});

test("a pull request the maintainer can merge waits for you here too", async () => {
  const response = await fixtureClient("populated").work(new AbortController().signal);
  if (!response.work.ok) throw new Error("missing fixture");
  const work = response.work.data;
  const pull = work.owners.flatMap((owner) => owner.pulls)[0];
  if (!pull) throw new Error("missing fixture");
  pull.waitingFor = { kind: "merge", who: "alpha" };
  render(<Status work={work} now={Date.parse(response.serverTime)} maintainer="alpha" />);
  expect(screen.getByText("Ready to merge · you").dataset.tone).toBe("attention");
});

test("a source read at an unknown time says so", async () => {
  const response = await fixtureClient("populated").work(new AbortController().signal);
  if (!response.work.ok) throw new Error("missing fixture");
  const work = response.work.data;
  work.sources = { tasks: { status: "ok", readAt: null } };
  render(<Status work={work} now={Date.parse(response.serverTime)} />);
  expect(region("Sources").getByText("read —")).toBeTruthy();
});

test("heads each named group with its own name and shows no age for a session not running", async () => {
  const response = await fixtureClient("roster").work(new AbortController().signal);
  if (!response.work.ok) throw new Error("missing fixture");
  render(<Status work={response.work.data} now={Date.parse(response.serverTime)} />);
  expect(cardNames()).toEqual(["Stewards", "Leads", "Monitors", "Other", "Unassigned", "Sources"]);
  const row = region("Monitors").getByRole("listitem");
  expect(row.querySelector(".ui-row-side")?.textContent).toBe("Not running");
});
