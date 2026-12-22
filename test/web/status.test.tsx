// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, test } from "vitest";
import { viewOf } from "../../src/web/App";
import { Status, totalWaiting } from "../../src/web/Status";
import { fixtureClient } from "../../src/web/stories/fixtures";

afterEach(cleanup);
test("routes the status hash", () => {
  expect(viewOf("#status")).toBe("status");
});
test("shows numeric PR-only total when tasks are unconfigured and unknown when counts are unreadable", async () => {
  const response = await fixtureClient("unconfigured").work(new AbortController().signal);
  if (!response.work.ok) throw new Error("missing fixture");
  const work = response.work.data;
  expect(totalWaiting(work)).toBe(1);
  const { rerender } = render(<Status work={work} now={Date.parse(response.serverTime)} />);
  expect(screen.getByText(/tasks: not configured/)).toBeTruthy();
  expect(screen.getByText("1")).toBeTruthy();
  work.sources.tasks = { status: "unreadable", readAt: null };
  expect(totalWaiting(work)).toBeNull();
  rerender(<Status work={work} now={Date.parse(response.serverTime)} />);
  expect(screen.getByText("unknown")).toBeTruthy();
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
  const section = screen.getByRole("heading", { name: "Stewards" }).closest("section")!;
  expect(
    Array.from(section.querySelectorAll("summary strong")).map((el) => el.textContent),
  ).toEqual(["example-priority", "example-quiet"]);
  expect(Array.from(document.querySelectorAll("h3")).map((heading) => heading.textContent)).toEqual(
    ["Stewards", "Leads", "Unassigned"],
  );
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
  const list = document.querySelector(".status-owner ul");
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
  expect(screen.getAllByText("Ready to merge · unknown")[0]?.className).toBe("pull-badge");
});

test("unconfigured tasks leave other counts visible and unassigned unknown", async () => {
  const response = await fixtureClient("unconfigured").work(new AbortController().signal);
  if (!response.work.ok) throw new Error("missing fixture");
  render(<Status work={response.work.data} now={Date.parse(response.serverTime)} />);
  expect(screen.getByText(/from pull requests only, tasks not configured/)).toBeTruthy();
  expect(
    screen.getByText(/tasks not configured · 1 waiting for you · 1 open PR · 1 running spore/),
  ).toBeTruthy();
  expect(
    screen.getByRole("heading", { name: "Unassigned" }).parentElement?.querySelector("p")
      ?.textContent,
  ).toBe("tasks not configured");
});
test("an empty owner says nothing open and unused groups are hidden", async () => {
  const response = await fixtureClient("empty").work(new AbortController().signal);
  if (!response.work.ok) throw new Error("missing fixture");
  render(<Status work={response.work.data} now={Date.parse(response.serverTime)} />);
  expect(screen.getByText("Nothing open")).toBeTruthy();
  expect(Array.from(document.querySelectorAll("h3")).map((heading) => heading.textContent)).toEqual(
    ["Stewards", "Unassigned"],
  );
});
