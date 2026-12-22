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
  const response = await fixtureClient("populated").work(new AbortController().signal);
  if (!response.work.ok) throw new Error("missing fixture");
  const work = response.work.data;
  work.sources.tasks = { status: "unconfigured", readAt: null };
  work.unowned.counts.forMaintainer = null;
  expect(totalWaiting(work)).toBe(2);
  const { rerender } = render(<Status work={work} now={Date.parse(response.serverTime)} />);
  expect(screen.getByText(/tasks: not configured/)).toBeTruthy();
  expect(screen.getByText("2")).toBeTruthy();
  work.sources.tasks = { status: "unreadable", readAt: null };
  expect(totalWaiting(work)).toBeNull();
  rerender(<Status work={work} now={Date.parse(response.serverTime)} />);
  expect(screen.getByText("unknown")).toBeTruthy();
  expect(screen.getByText(/– waiting for Niels/)).toBeTruthy();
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
  expect(document.querySelectorAll("summary")[3]?.textContent).toContain("Unassigned");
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
  expect(screen.getByText("Ready to merge · unknown").className).toBe("pull-badge");
});
