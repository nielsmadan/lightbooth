// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, test } from "vitest";
import { PullsView } from "../../src/web/Pulls";
import { fixtureClient } from "../../src/web/stories/fixtures";

afterEach(cleanup);

test("groups actionable pulls, labels blockers and shows reviewed answers", async () => {
  render(<PullsView client={fixtureClient("populated")} localNow={0} />);
  const yours = (await screen.findByRole("heading", { name: "Waiting for you 2" })).closest(
    "section",
  );
  const others = screen.getByRole("heading", { name: "Waiting on others 8" }).closest("section");
  if (!yours || !others) throw new Error("missing group");
  expect(within(yours).getByText("Your review")).toBeTruthy();
  expect(within(yours).getByText("Ready to merge · you").dataset.tone).toBe("attention");
  expect(within(yours).getByText("Your review").dataset.tone).toBe("attention");
  expect(within(others).getByText("Ready to merge · example-agent").dataset.tone).toBe("ok");
  for (const label of [
    "Review by example-agent",
    "Checks failing",
    "Checks running",
    "Merge conflict · example-agent",
    "example-agent to act",
    "example-unknown",
  ]) {
    expect(within(others).getByText(label)).toBeTruthy();
  }
  expect(within(others).getAllByText("Unowned")).toHaveLength(1);
  expect(within(yours).getByText("For you:").parentElement?.textContent).toBe(
    "For you: review example decision",
  );
  expect(within(yours).getByText("Look closer:").parentElement?.textContent).toBe(
    "Look closer: inspect example change",
  );
  expect(within(others).queryByText("For you:")).toBeNull();
  const link = within(yours).getByRole("link", {
    name: "Example pull request 1 · example-repo #1",
  });
  expect(link.getAttribute("target")).toBe("_blank");
  expect(link.getAttribute("rel")).toBe("noopener noreferrer");
  const draft = within(others).getByText("#7").closest(".ui-row-meta");
  expect([...(draft?.children ?? [])].map((item) => item.textContent)).toEqual([
    "example-repo",
    "#7",
    "alpha",
    "Draft",
    "checks passing",
  ]);
  expect(within(yours).getByText(/updated 1s ago/)).toBeTruthy();
});

test("history starts collapsed and incomplete repositories are expanded", async () => {
  const { unmount } = render(<PullsView client={fixtureClient("populated")} localNow={0} />);
  const closed = await screen.findByText("Closed (1)");
  const merged = screen.getByText("Merged (1)");
  expect(closed.closest("details")?.open).toBe(false);
  expect(merged.closest("details")?.open).toBe(false);
  fireEvent.click(closed);
  expect(closed.closest("details")?.open).toBe(true);
  expect(screen.getByText(/closed 1 min ago/)).toBeTruthy();
  fireEvent.click(merged);
  expect(screen.getByText(/merged 12s ago/)).toBeTruthy();
  unmount();
  render(<PullsView client={fixtureClient("partial")} localNow={0} />);
  const repos = await screen.findByText("Repositories (1) · incomplete");
  expect(repos.closest("details")?.open).toBe(true);
  expect(screen.getByText("never read")).toBeTruthy();
});

test("shows a source error panel", async () => {
  render(<PullsView client={fixtureClient("error")} localNow={0} />);
  expect((await screen.findByRole("alert")).textContent).toContain("Example source unavailable");
});

test("sorts blockers and preserves safe links and unambiguous repository names", async () => {
  const client = fixtureClient("populated");
  const response = await client.pulls(new AbortController().signal);
  if (!response.pulls.ok) throw new Error("missing fixture");
  const repo = response.pulls.data.repos[0];
  if (!repo?.pulls[0] || !repo.pulls[2]) throw new Error("missing pulls");
  repo.repo = "example-owner/example-repo";
  repo.pulls[2].url = "https://example.com/unsafe";
  repo.pulls[2].waitingFor = { kind: "merge", who: "example-agent" };
  response.pulls.data.repos.push({
    ...repo,
    repo: "example-other/example-repo",
    pulls: [{ ...repo.pulls[0], number: 30, title: "Example other pull" }],
  });
  client.pulls = async () => response;
  render(<PullsView client={client} localNow={0} />);
  const others = (await screen.findByRole("heading", { name: "Waiting on others 8" })).closest(
    "section",
  );
  if (!others) throw new Error("missing group");
  const rows = within(others).getAllByRole("listitem");
  expect(rows.map((row) => row.querySelector(".ui-pill")?.textContent)).toEqual([
    "Merge conflict · example-agent",
    "Checks failing",
    "Checks running",
    "example-agent to act",
    "Ready to merge · example-agent",
    "Ready to merge · example-agent",
    "Unowned",
    "example-unknown",
  ]);
  expect(within(others).getByText("Example pull request 3").closest("a")).toBeNull();
  expect(within(others).getAllByText("example-owner/example-repo")).toHaveLength(8);
  expect(screen.getByText("#30").previousElementSibling?.textContent).toBe(
    "example-other/example-repo",
  );
});

test("retains unknown states and incomplete coverage warnings", async () => {
  const client = fixtureClient("populated");
  const response = await client.pulls(new AbortController().signal);
  if (!response.pulls.ok || !response.pulls.data.repos[0]?.pulls[0])
    throw new Error("missing fixture");
  response.pulls.data.repos[0].pulls = [
    { ...response.pulls.data.repos[0].pulls[0], state: "queued" },
  ];
  response.pulls.warnings = ["Example partial data"];
  client.pulls = async () => response;
  render(<PullsView client={client} localNow={0} />);
  expect(await screen.findByText(/State: queued/)).toBeTruthy();
  const repos = screen.getByText("Repositories (1) · incomplete");
  expect(repos.closest("details")?.open).toBe(true);
  fireEvent.click(repos);
  await waitFor(() => expect(repos.closest("details")?.open).toBe(true));
  expect(screen.getAllByText(/repository coverage may be incomplete/)).toHaveLength(4);
});

test("removes a leading Yes and hyphen while retaining text without a prefix", async () => {
  const client = fixtureClient("populated");
  const response = await client.pulls(new AbortController().signal);
  if (!response.pulls.ok || !response.pulls.data.repos[0]?.pulls[0])
    throw new Error("missing fixture");
  const pull = response.pulls.data.repos[0].pulls[0];
  pull.maintainerText = " Yes - inspect `example`";
  pull.lookCloserText = "Plain `example` text";
  client.pulls = async () => response;
  render(<PullsView client={client} localNow={0} />);
  expect((await screen.findByText("For you:")).parentElement?.textContent).toBe(
    "For you: inspect example",
  );
  expect(screen.getByText("Look closer:").parentElement?.textContent).toBe(
    "Look closer: Plain example text",
  );
});

test("an unread repository leaves the counts unknown instead of zero", async () => {
  const response = await fixtureClient("populated").pulls(new AbortController().signal);
  if (!response.pulls.ok) throw new Error("missing fixture");
  const [repo] = response.pulls.data.repos;
  if (!repo) throw new Error("missing fixture");
  response.pulls.data.repos = [{ ...repo, readAt: null, complete: false, pulls: [] }];
  const client = { ...fixtureClient("populated"), pulls: async () => response };
  render(<PullsView client={client} localNow={0} />);
  expect(await screen.findByText(/^— open across 1 repository, coverage is/)).toBeTruthy();
  const stat = (label: string) =>
    screen.getByText(label, { selector: ".ui-stat-label" }).parentElement?.textContent;
  expect(stat("Waiting for you")).toBe("—Not known Waiting for you");
  expect(stat("Waiting on others")).toBe("—Not known Waiting on others");
});

test("the maintainer reads as you wherever a pull request names them", async () => {
  const response = await fixtureClient("populated").pulls(new AbortController().signal);
  if (!response.pulls.ok) throw new Error("missing fixture");
  const { maintainer, repos } = response.pulls.data;
  const [repo] = repos;
  const [pull] = repo?.pulls ?? [];
  if (!repo || !pull) throw new Error("missing fixture");
  const waiting = (number: number, kind: string) => ({
    ...pull,
    number,
    waitingFor: { kind, who: maintainer },
  });
  repo.pulls = [
    waiting(1, "reviewer"),
    waiting(2, "conflict"),
    waiting(3, "author"),
    { ...pull, number: 4, state: "merged", mergedBy: maintainer, mergedAt: pull.updatedAt },
  ];
  const client = { ...fixtureClient("populated"), pulls: async () => response };
  render(<PullsView client={client} localNow={0} />);
  expect(await screen.findByText("Review by you")).toBeTruthy();
  expect(screen.getByText("Merge conflict · you")).toBeTruthy();
  expect(screen.getByText("You to act")).toBeTruthy();
  expect(screen.getByText("merged by you")).toBeTruthy();
});
