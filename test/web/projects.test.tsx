// @vitest-environment jsdom
import { act, cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, expect, test } from "vitest";
import { AppScreen, projectOf, viewOf } from "../../src/web/App";
import { Projects } from "../../src/web/Projects";
import { selectProjects } from "../../src/web/projectsData";
import { fixtureClient } from "../../src/web/stories/fixtures";

afterEach(cleanup);

test("routes #projects and #projects/<name> hashes", () => {
  expect(viewOf("#projects")).toBe("projects");
  expect(projectOf("#projects")).toBeNull();
  expect(viewOf("#projects/alpha")).toBe("projects");
  expect(projectOf("#projects/alpha")).toBe("alpha");
  expect(projectOf("#projects/my%20project")).toBe("my project");
  expect(projectOf("#projects/")).toBeNull();
});

test("lists every project including empty ones and orders waiting / in-progress first", async () => {
  const client = fixtureClient("plans");
  const [workRes, pullsRes] = await Promise.all([
    client.work(new AbortController().signal),
    client.pulls(new AbortController().signal),
  ]);
  if (!workRes.work.ok) throw new Error("missing fixture");
  const work = workRes.work.data;

  // Put empty project first in raw input to verify sorting moves active/waiting projects ahead.
  work.projects = [
    { name: "zeta-empty", owner: "example-lead-c", repos: ["example-org/zeta"] },
    { name: "gamma", owner: "example-lead-c", repos: null },
    { name: "beta", owner: "example-lead-b", repos: ["example-org/beta"] },
    { name: "alpha", owner: "example-lead-a", repos: ["example-owner/example-repo"] },
  ];

  const data = selectProjects(work, pullsRes);
  expect(data.available).toBe(true);
  expect(data.projects.map((p) => p.name)).toEqual(["alpha", "beta", "gamma", "zeta-empty"]);

  const alpha = data.projects[0];
  expect(alpha?.owner).toBe("example-lead-a");
  expect(alpha?.sessionState).toBe("working");
  expect(alpha?.counts).toEqual({
    inProgress: 2,
    blocked: 1,
    notStarted: 4,
    byState: [
      { state: "ready", count: 3 },
      { state: "inbox", count: 1 },
    ],
  });
  expect(alpha?.nowTasks.map((t) => t.title)).toEqual([
    "Keep fleet health checks green",
    "Ship parser extension",
  ]);
  expect(alpha?.openPulls?.length).toBeGreaterThan(0);
  expect(alpha?.waitingCount).toBeGreaterThan(0);

  const gamma = data.projects.find((p) => p.name === "gamma");
  expect(gamma?.repos).toBeNull();
  expect(gamma?.openPulls).toBeNull();

  const empty = data.projects.find((p) => p.name === "zeta-empty");
  expect(empty?.tasks).toEqual([]);
  expect(empty?.counts).toEqual({ inProgress: 0, blocked: 0, notStarted: 0, byState: [] });
});

test("orders waiting-for-maintainer ahead of in-progress-only and quiet projects", async () => {
  const client = fixtureClient("plans");
  const [workRes, pullsRes] = await Promise.all([
    client.work(new AbortController().signal),
    client.pulls(new AbortController().signal),
  ]);
  if (!workRes.work.ok) throw new Error("missing fixture");
  const work = workRes.work.data;
  const betaTask = work.owners.find((o) => o.name === "example-lead-b")?.tasks[0];
  if (!betaTask) throw new Error("missing beta task");
  betaTask.forMaintainer = true;
  betaTask.phase = "ready";

  // Remove waiting pulls from alpha so alpha is in-progress-only while beta is waiting-for-maintainer.
  work.projects = [
    { name: "quiet", owner: "example-lead-c", repos: [] },
    { name: "alpha", owner: "example-lead-a", repos: [] },
    { name: "beta", owner: "example-lead-b", repos: [] },
  ];

  const data = selectProjects(work, pullsRes);
  expect(data.projects.map((p) => p.name)).toEqual(["beta", "alpha", "quiet"]);
});

test("renders projects with links to #projects/<name> and handles repos: null", async () => {
  const client = fixtureClient("plans");
  const [workRes, pullsRes] = await Promise.all([
    client.work(new AbortController().signal),
    client.pulls(new AbortController().signal),
  ]);
  if (!workRes.work.ok) throw new Error("missing fixture");

  render(
    <Projects work={workRes.work.data} pulls={pullsRes} now={Date.parse(workRes.serverTime)} />,
  );
  const alphaLink = screen.getByRole("link", { name: /alpha/ });
  expect(alphaLink.getAttribute("href")).toBe("#projects/alpha");
  expect(screen.getByText("repos unavailable")).toBeTruthy();
  expect(screen.getByRole("link", { name: /delta/ })).toBeTruthy();
});

test("project page renders repos, open PRs, and that project's Plan", async () => {
  const client = fixtureClient("plans");
  const [workRes, pullsRes] = await Promise.all([
    client.work(new AbortController().signal),
    client.pulls(new AbortController().signal),
  ]);
  if (!workRes.work.ok) throw new Error("missing fixture");

  render(
    <Projects
      work={workRes.work.data}
      pulls={pullsRes}
      now={Date.parse(workRes.serverTime)}
      selected="alpha"
    />,
  );
  expect(screen.getByRole("link", { name: "All projects" }).getAttribute("href")).toBe("#projects");
  const reposCard = within(screen.getByRole("region", { name: "Repositories" }));
  expect(reposCard.getByText("example-owner/example-repo")).toBeTruthy();
  const planCard = within(screen.getByRole("region", { name: "Plan" }));
  expect(
    within(planCard.getByRole("region", { name: "Now" })).getByText("Ship parser extension"),
  ).toBeTruthy();
  expect(
    within(planCard.getByRole("region", { name: "Later (step 2)" })).getByText(
      "Add parallel step layout",
    ),
  ).toBeTruthy();
  expect(planCard.queryByText("Investigate timeout on retry")).toBeNull();
});

test("project page handles repos: null and empty project cleanly", async () => {
  const client = fixtureClient("plans");
  const [workRes, pullsRes] = await Promise.all([
    client.work(new AbortController().signal),
    client.pulls(new AbortController().signal),
  ]);
  if (!workRes.work.ok) throw new Error("missing fixture");

  const { rerender } = render(
    <Projects
      work={workRes.work.data}
      pulls={pullsRes}
      now={Date.parse(workRes.serverTime)}
      selected="gamma"
    />,
  );
  expect(
    within(screen.getByRole("region", { name: "Repositories" })).getByText(
      "Repositories could not be read",
    ),
  ).toBeTruthy();

  rerender(
    <Projects
      work={workRes.work.data}
      pulls={pullsRes}
      now={Date.parse(workRes.serverTime)}
      selected="delta"
    />,
  );
  expect(screen.getByText("No open tasks in this project")).toBeTruthy();
});

test("shows not available message when projects is missing (older build)", async () => {
  const client = fixtureClient("populated");
  render(<AppScreen client={client} view="projects" localNow={0} />);
  await act(async () => {});
  expect(screen.getByText("Projects and plans are not available yet")).toBeTruthy();
});

test("uses waitingForMaintainer list for pull/task counts, onHold exclusion, and snoozed propagation", async () => {
  const client = fixtureClient("plans");
  const [workRes, pullsRes] = await Promise.all([
    client.work(new AbortController().signal),
    client.pulls(new AbortController().signal),
  ]);
  if (!workRes.work.ok) throw new Error("missing fixture");
  const work = workRes.work.data;
  const leadA = work.owners.find((o) => o.name === "example-lead-a");
  if (!leadA) throw new Error("missing leadA");
  const snoozedTask = leadA.tasks.find((t) => t.key === "AL-2");
  if (!snoozedTask) throw new Error("missing AL-2");
  snoozedTask.forMaintainer = true;

  work.waitingForMaintainer = {
    complete: true,
    problems: [],
    items: [
      {
        kind: "pull",
        key: "example-owner/example-repo#1",
        title: "Example pull request 1",
        url: "https://github.com/example-owner/example-repo/pull/1",
        owner: "alpha",
        since: "2026-01-01T10:00:00Z",
        reason: "Review requested",
        needs: null,
        askedBy: null,
        detail: null,
        bot: null,
      },
      {
        kind: "task",
        key: "AL-1",
        title: "Ship parser extension",
        url: null,
        owner: "example-lead-a",
        since: "2026-01-01T10:00:00Z",
        reason: "Waiting",
        needs: null,
        askedBy: null,
        detail: null,
        bot: null,
      },
      {
        // AL-4 is blocked, so selectList marks it onHold and selectProjects must exclude it.
        kind: "task",
        key: "AL-4",
        title: "Add Projects overview tab",
        url: null,
        owner: "example-lead-a",
        since: "2026-01-01T10:00:00Z",
        reason: "Blocked",
        needs: null,
        askedBy: null,
        detail: null,
        bot: null,
      },
    ],
    snoozed: [
      {
        kind: "task",
        key: "AL-2",
        title: "Add parallel step layout",
        url: null,
        owner: "example-lead-a",
        since: "2026-01-01T10:00:00Z",
        reason: "Snoozed",
        needs: null,
        askedBy: null,
        detail: null,
        bot: null,
        until: "2026-01-02T09:00:00Z",
      },
    ],
  };

  const data = selectProjects(work, pullsRes);
  const alpha = data.projects.find((p) => p.name === "alpha");
  expect(alpha?.waitingCount).toBe(2);
  expect(alpha?.tasks.find((t) => t.key === "AL-2")?.snoozed).toBe(true);
});

test("counts not-started tasks per state on tiles and project page, caps tile now titles at 2 with +N more, and labels overview waiting stat", async () => {
  const client = fixtureClient("plans");
  const [workRes, pullsRes] = await Promise.all([
    client.work(new AbortController().signal),
    client.pulls(new AbortController().signal),
  ]);
  if (!workRes.work.ok) throw new Error("missing fixture");
  const work = workRes.work.data;
  const leadA = work.owners.find((o) => o.name === "example-lead-a");
  const baseTask = leadA?.tasks[0];
  if (!leadA || !baseTask) throw new Error("missing leadA");
  leadA.tasks.push(
    { ...baseTask, key: "AL-9", title: "Third active task", phase: "in_progress", state: "doing" },
    {
      ...baseTask,
      key: "AL-10",
      title: "Fourth active task",
      phase: "in_progress",
      state: "doing",
    },
  );

  const { rerender } = render(
    <Projects work={work} pulls={pullsRes} now={Date.parse(workRes.serverTime)} />,
  );
  expect(screen.getByText("Waiting for you in these projects")).toBeTruthy();

  const alphaTile = screen.getByRole("link", { name: /alpha/ });
  expect(within(alphaTile).getByText("3 ready")).toBeTruthy();
  expect(within(alphaTile).getByText("1 inbox")).toBeTruthy();
  expect(within(alphaTile).getByText("+2 more")).toBeTruthy();
  expect(within(alphaTile).queryByText("Third active task")).toBeNull();
  expect(within(alphaTile).queryByText("Fourth active task")).toBeNull();

  rerender(
    <Projects work={work} pulls={pullsRes} now={Date.parse(workRes.serverTime)} selected="alpha" />,
  );
  expect(screen.getByText("Not started")).toBeTruthy();
  expect(screen.getByText("3 ready · 1 inbox")).toBeTruthy();
});

test("uses server project counts and waitingCount when present, falling back when missing", async () => {
  const client = fixtureClient("plans");
  const [workRes, pullsRes] = await Promise.all([
    client.work(new AbortController().signal),
    client.pulls(new AbortController().signal),
  ]);
  if (!workRes.work.ok) throw new Error("missing fixture");
  const work = workRes.work.data;
  work.projects = [
    {
      name: "alpha",
      owner: "example-lead-a",
      repos: ["example-owner/example-repo"],
      waitingCount: 11,
      waitingComplete: true,
      counts: {
        inProgress: 8,
        blocked: 4,
        notStarted: 6,
        byState: [{ state: "queued", count: 6 }],
      },
    },
    {
      name: "beta",
      owner: "example-lead-b",
      repos: [],
      waitingCount: 2,
      waitingComplete: false,
      counts: {
        inProgress: null,
        blocked: null,
        notStarted: null,
        byState: null,
      },
    },
    {
      name: "gamma",
      owner: null,
      repos: null,
      waitingCount: null,
      waitingComplete: false,
      counts: null,
    },
  ];

  const data = selectProjects(work, pullsRes);
  const alpha = data.projects.find((p) => p.name === "alpha");
  expect(alpha?.waitingCount).toBe(11);
  expect(alpha?.waitingComplete).toBe(true);
  expect(alpha?.counts).toEqual({
    inProgress: 8,
    blocked: 4,
    notStarted: 6,
    byState: [{ state: "queued", count: 6 }],
  });

  const beta = data.projects.find((p) => p.name === "beta");
  expect(beta?.waitingCount).toBe(2);
  expect(beta?.waitingComplete).toBe(false);
  expect(beta?.counts).toEqual({
    inProgress: null,
    blocked: null,
    notStarted: null,
    byState: null,
  });

  const gamma = data.projects.find((p) => p.name === "gamma");
  expect(gamma?.waitingCount).toBeNull();
  expect(gamma?.waitingComplete).toBe(false);
  expect(gamma?.counts).toEqual({
    inProgress: null,
    blocked: null,
    notStarted: null,
    byState: null,
  });

  render(<Projects work={work} pulls={pullsRes} now={Date.parse(workRes.serverTime)} />);
  const alphaTile = screen.getByRole("link", { name: /alpha/ });
  expect(within(alphaTile).getByText("11 waiting for you")).toBeTruthy();
  expect(within(alphaTile).getByText("8 in progress")).toBeTruthy();
  expect(within(alphaTile).getByText("6 queued")).toBeTruthy();
  expect(within(alphaTile).getByText("4 blocked")).toBeTruthy();

  const betaTile = screen.getByRole("link", { name: /beta/ });
  expect(within(betaTile).getByText("2+ waiting for you")).toBeTruthy();
  expect(within(betaTile).getByText("— in progress")).toBeTruthy();
  expect(within(betaTile).getByText("— blocked")).toBeTruthy();

  const gammaTile = screen.getByRole("link", { name: /gamma/ });
  expect(within(gammaTile).getByText("— waiting for you")).toBeTruthy();
  expect(screen.getByText("3 projects, active unknown")).toBeTruthy();
});

test("shows unknown waiting chip on tile when waitingCount is 0 and incomplete", async () => {
  const client = fixtureClient("plans");
  const [workRes, pullsRes] = await Promise.all([
    client.work(new AbortController().signal),
    client.pulls(new AbortController().signal),
  ]);
  if (!workRes.work.ok) throw new Error("missing fixture");
  const work = workRes.work.data;
  work.projects = [
    {
      name: "alpha",
      owner: "example-lead-a",
      repos: null,
      waitingCount: 0,
      waitingComplete: false,
      counts: { inProgress: 0, blocked: 0, notStarted: 0, byState: [] },
    },
  ];
  render(<Projects work={work} pulls={pullsRes} now={Date.parse(workRes.serverTime)} />);
  const alphaTile = screen.getByRole("link", { name: /alpha/ });
  expect(within(alphaTile).getByText("— waiting for you")).toBeTruthy();
});

test("renders unknown stats on project detail when server counts are null", async () => {
  const client = fixtureClient("plans");
  const [workRes, pullsRes] = await Promise.all([
    client.work(new AbortController().signal),
    client.pulls(new AbortController().signal),
  ]);
  if (!workRes.work.ok) throw new Error("missing fixture");
  const work = workRes.work.data;
  work.projects = [
    {
      name: "alpha",
      owner: "example-lead-a",
      repos: [],
      waitingCount: null,
      waitingComplete: false,
      counts: null,
    },
  ];

  render(
    <Projects work={work} pulls={pullsRes} now={Date.parse(workRes.serverTime)} selected="alpha" />,
  );
  const notKnown = screen.getAllByText("Not known");
  expect(notKnown.length).toBe(4);
});
