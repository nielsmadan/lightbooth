// @vitest-environment jsdom
import { act, cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, test, vi } from "vitest";
import type { WorkSnapshot } from "../../src/shared/api";
import { AppScreen } from "../../src/web/App";
import type { Client } from "../../src/web/api";
import { fixtureClient } from "../../src/web/stories/fixtures";
import { listItems } from "../../src/web/TodoView";
import { listSummary, proposalPath, selectList } from "../../src/web/todo";

afterEach(cleanup);

type State = Parameters<typeof fixtureClient>[0];
type List = NonNullable<WorkSnapshot["waitingForMaintainer"]>;
const signal = new AbortController().signal;

async function show(state: State, view: "todo" | "home" = "todo", client = fixtureClient(state)) {
  render(<AppScreen client={client} view={view} localNow={0} />);
  await act(async () => {});
}

const card = (name: RegExp | string) => within(screen.getByRole("region", { name }));
const tab = () => screen.getByRole("link", { name: /^Todo/ }).textContent;
const texts = (scope: ReturnType<typeof card>) =>
  scope.queryAllByRole("listitem").map((row) => row.textContent ?? "");

async function withList(change: (list: List) => List): Promise<Client> {
  const client = fixtureClient("todo-list");
  const response = await client.work(signal);
  const { work } = response;
  if (!work.ok || !work.data.waitingForMaintainer) throw new Error("missing fixture");
  const waitingForMaintainer = change(work.data.waitingForMaintainer);
  const changed = { ...work, data: { ...work.data, waitingForMaintainer } };
  return { ...client, work: async () => ({ ...response, work: changed }) };
}

describe("Todo with the single list", () => {
  test("groups the list by kind in the order it arrives", async () => {
    await show("todo-list");
    const titles = screen.getAllByRole("region").map((region) => region.querySelector("h2"));
    expect(titles.map((title) => title?.textContent)).toEqual([
      "Pull requests 2",
      "Tasks 4",
      "Blocked on you 1",
    ]);
    const pulls = texts(card(/^Pull requests/));
    expect(pulls[0]).toContain("example-owner/example-repo#7");
    expect(pulls[0]).toContain("waiting 5 d");
    expect(pulls[0]).toContain("Review requested");
    expect(pulls[1]).toContain("example-owner/example-repo#1");
    const tasks = texts(card(/^Tasks/));
    expect(tasks[0]).toContain("Example decision with a proposal");
    expect(tasks[0]).toContain("alpha");
    expect(tasks[1]).toContain("waiting 1 h");
    expect(screen.getByText("7 things wait for you, 1 on hold.")).toBeTruthy();
    expect(tab()).toBe("Todo7 waiting for you");
  });

  test("folds a task that is blocked and never a wait", async () => {
    await show("todo-list");
    const group = screen.getByText("On hold (1)").closest("details");
    if (!group) throw new Error("missing group");
    expect(group.open).toBe(false);
    expect(within(group).getByText("Example task on hold")).toBeTruthy();
    expect(card(/^Blocked on you/).getByText("Example task blocked on an answer")).toBeTruthy();
    expect(card(/^Blocked on you/).queryByText(/On hold/)).toBeNull();
  });

  test("shows no age for an unknown since", async () => {
    await show("todo-list");
    const row = card(/^Tasks/)
      .getByText("Example task with an unknown age")
      .closest("li");
    expect(row?.textContent).toBe("Example task with an unknown ageEX-41");
  });

  test("offers a proposal path from the url or the reason for copying", async () => {
    await show("todo-list");
    expect(screen.getByRole("button", { name: "Copy proposals/example-decision.md" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Copy proposals/example-answer.md" })).toBeTruthy();
  });

  test("links only https urls", async () => {
    const client = await withList((list) => ({
      ...list,
      items: list.items.map((item, index) => ({
        ...item,
        url: index === 0 ? "http://example.com/plain" : "javascript:alert(1)",
      })),
    }));
    await show("todo-list", "todo", client);
    expect(screen.getByText("http://example.com/plain").closest("a")).toBeNull();
    const links = within(screen.getByRole("main")).queryAllByRole("link");
    expect(links).toEqual([]);
  });

  test("an incomplete list is a lower bound with its problems folded", async () => {
    await show("todo-list-partial");
    expect(tab()).toBe("Todo8+ waiting for you");
    expect(screen.getByText("Some sources could not be read")).toBeTruthy();
    const problem = screen.getByText("Example search failed: review requests");
    expect(problem.closest("details")?.open).toBe(false);
    expect(
      screen.getByText("8+ things wait for you, 1 on hold. Part of the list can't be read."),
    ).toBeTruthy();
    expect(card(/^Pull requests/).getByText("2+")).toBeTruthy();
  });

  test("shows an unknown kind as a plain row under Other", async () => {
    await show("todo-list-partial");
    expect(texts(card(/^Other/))).toEqual(["Example item of a new kindwaiting 15 minEX-90"]);
  });

  test("an empty list says nothing waits", async () => {
    await show("todo-list-empty");
    expect(screen.getAllByText("Nothing waiting for you")).toHaveLength(3);
    expect(screen.getByText("Nothing waits for you.")).toBeTruthy();
    expect(tab()).toBe("Todo");
  });

  test("an older Slime Mold keeps the two cards", async () => {
    await show("todo");
    expect(card(/^Pull requests for you/).getByText("Your review")).toBeTruthy();
    expect(card(/^Decisions and tasks for you/).getByText("On hold (1)")).toBeTruthy();
  });
});

describe("Home with the single list", () => {
  const waiting = () =>
    screen
      .getAllByText("Waiting for you")
      .map((element) => element.closest("a, .ui-stat")?.querySelector(".ui-stat-value"))
      .flatMap((value) => (value ? [value.textContent] : []));

  test("counts the same as Todo and lists the oldest five that are not on hold", async () => {
    await show("todo-list", "home");
    expect(tab()).toBe("Todo7 waiting for you");
    expect(waiting()).toEqual(["7", "2"]);
    const box = card(/^Waiting for you/);
    expect(texts(box).map((row) => row.match(/EX-\d+|#\d+/)?.[0])).toEqual([
      "EX-52",
      "#7",
      "EX-31",
      "#1",
      "EX-40",
    ]);
    expect(box.getByText("Oldest 5 of 7 · 1 on hold")).toBeTruthy();
    expect(screen.getByText(/^7 things wait for you ·/)).toBeTruthy();
  });

  test("marks every count as a lower bound when the list is incomplete", async () => {
    await show("todo-list-partial", "home");
    expect(tab()).toBe("Todo8+ waiting for you");
    expect(waiting()).toEqual(["8+", "2+"]);
    expect(card(/^Waiting for you/).getByText("Some sources could not be read")).toBeTruthy();
  });

  test("leaves the notices of the other pull request source to their own card", async () => {
    const client = fixtureClient("todo-list");
    const response = await client.pulls(signal);
    if (!response.pulls.ok) throw new Error("missing fixture");
    for (const repo of response.pulls.data.repos) repo.complete = false;
    await show("todo-list", "home", { ...client, pulls: vi.fn(async () => response) });
    expect(card(/^Waiting for you/).queryByText(/not fully read/)).toBeNull();
    expect(card(/^Pull requests/).getByText(/not fully read/)).toBeTruthy();
    expect(waiting()).toEqual(["7", "2"]);
  });
});

test("selects no list from a failed or older work source", async () => {
  expect(selectList(null)).toBeNull();
  for (const state of ["error", "todo"] as const)
    expect(selectList(await fixtureClient(state).work(signal))).toBeNull();
});

test("an incomplete empty list cannot say that nothing waits", () => {
  expect(
    listSummary({ items: [], snoozed: null, problems: [], total: { count: 0, complete: false } }),
  ).toBe("Part of the list can't be read.");
});

test.each([
  [null, undefined],
  ["not a time", undefined],
  ["2026-01-01T12:00:00Z", "waiting 3 d"],
])("since %j reads as %j", (since, age) => {
  const item = {
    kind: "task",
    key: "EX-1",
    title: "Example",
    url: null,
    owner: null,
    reason: null,
  };
  render(
    listItems(
      [{ item: { ...item, since }, onHold: false }],
      Date.parse("2026-01-04T12:00:00Z"),
      null,
    ),
  );
  expect(document.querySelector(".ui-row-age")?.textContent).toBe(age);
});

test.each([
  [null, null],
  ["Decide proposals/example.md.", "proposals/example.md"],
  ["proposals/example.md", "proposals/example.md"],
  ["see (proposals/a/b.md) today", "proposals/a/b.md"],
  ["proposals/../secret.md", null],
  ["state/proposals/example.md", null],
  ["old-proposals/example.md", null],
])("finds the proposal in %j", (text, path) => {
  expect(proposalPath(text)).toBe(path);
});
