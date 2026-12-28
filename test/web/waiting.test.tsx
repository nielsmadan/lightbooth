// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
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
  test("groups the list by PRs, Decisions, Actions and folds On hold after them", async () => {
    await show("todo-list");
    const titles = screen.getAllByRole("region").map((region) => region.querySelector("h2"));
    expect(titles.map((title) => title?.textContent)).toEqual([
      "PRs 2",
      "Decisions 2",
      "Actions 2",
      "On hold 1",
    ]);
    const pulls = texts(card(/^PRs/));
    expect(pulls[0]).toContain("example-owner/example-repo#7");
    expect(pulls[0]).toContain("waiting 5 d");
    expect(pulls[0]).toContain("Review requested");
    expect(pulls[1]).toContain("example-owner/example-repo#1");
    const decisions = texts(card(/^Decisions/));
    expect(decisions[0]).toContain("Example task blocked on an answer");
    expect(decisions[0]).toContain("alpha");
    expect(decisions[1]).toContain("Example decision with a proposal");
    expect(decisions[1]).toContain("alpha");
    expect(decisions[1]).toContain("Example question: choose option one or option two");
    const actions = texts(card(/^Actions/));
    expect(actions[0]).toContain("Example task with a web link");
    expect(actions[0]).toContain("waiting 1 h");
    expect(screen.getByText("6 things wait for you, 1 on hold.")).toBeTruthy();
    expect(tab()).toBe("Todo6 waiting for you");
  });

  test("folds parked items into one On hold group outside the active groups", async () => {
    await show("todo-list");
    const group = card(/^On hold/)
      .getByText("Parked for now")
      .closest("details");
    if (!group) throw new Error("missing group");
    expect(group.open).toBe(false);
    expect(within(group).getByText("Example task on hold")).toBeTruthy();
    expect(card(/^Decisions/).queryByText(/On hold/)).toBeNull();
    expect(card(/^Actions/).queryByText(/On hold/)).toBeNull();
  });

  test("shows no age for an unknown since", async () => {
    await show("todo-list");
    const row = card(/^Actions/)
      .getByText("Example task with an unknown age")
      .closest("li");
    expect(row?.textContent).toBe("Example task with an unknown ageEX-41");
  });

  test("offers a proposal path from the url or the reason for copying", async () => {
    await show("todo-list");
    expect(screen.getByRole("button", { name: "Copy proposals/example-decision.md" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Copy proposals/example-answer.md" })).toBeTruthy();
  });

  test("shows matching instructions once with their line breaks and proposal copy button", async () => {
    const detail = "Read proposals/example.md.\nTry the shortcut.";
    const client = await withList((list) => ({
      ...list,
      items: list.items.map((item) =>
        item.key === "EX-41"
          ? { ...item, needs: "confirm", reason: `  ${detail}\n`, detail }
          : item,
      ),
    }));
    await show("todo-list", "todo", client);
    const group = card("To confirm");
    fireEvent.click(group.getByText("Example task with an unknown age"));
    expect(group.getByText(/Try the shortcut/).textContent).toBe(detail);
    expect(group.getByRole("button", { name: "Copy proposals/example.md" })).toBeTruthy();
  });

  test("shows both the reason and instructions when they differ", async () => {
    const client = await withList((list) => ({
      ...list,
      items: list.items.map((item) =>
        item.key === "EX-41"
          ? { ...item, needs: "confirm", reason: "Check the shortcut.", detail: "Press Escape." }
          : item,
      ),
    }));
    await show("todo-list", "todo", client);
    const group = card("To confirm");
    fireEvent.click(group.getByText("Example task with an unknown age"));
    expect(group.getByText("Check the shortcut.")).toBeTruthy();
    expect(group.getByText("Press Escape.")).toBeTruthy();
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
    expect(tab()).toBe("Todo7+ waiting for you");
    expect(screen.getByText("Some sources could not be read")).toBeTruthy();
    const problem = screen.getByText("Example search failed: review requests");
    expect(problem.closest("details")?.open).toBe(false);
    expect(
      screen.getByText("7+ things wait for you, 1 on hold. Part of the list can't be read."),
    ).toBeTruthy();
    expect(card(/^PRs/).getByText("2+")).toBeTruthy();
  });

  test("puts an unknown kind and unknown mark into Actions with no Other group", async () => {
    await show("todo-list-unknown");
    expect(screen.queryByRole("region", { name: /^Other/ })).toBeNull();
    const actions = texts(card(/^Actions/));
    expect(actions.some((text) => text.includes("Example item of a new kind"))).toBe(true);
    expect(actions.some((text) => text.includes("EX-90"))).toBe(true);
  });

  test("omits Decisions when no item carries a mark and keeps legacy blocked on-hold folding", async () => {
    await show("todo-list-no-marks");
    const titles = screen.getAllByRole("region").map((region) => region.querySelector("h2"));
    expect(titles.map((title) => title?.textContent)).toEqual(["PRs 2", "Actions 4", "On hold 1"]);
    expect(screen.queryByText("Decisions")).toBeNull();
    expect(tab()).toBe("Todo6 waiting for you");
    expect(screen.getByText("6 things wait for you, 1 on hold.")).toBeTruthy();
  });

  test("a list with only parked items says nothing waits and names how many are on hold", async () => {
    await show("todo-list-parked");
    const titles = screen.getAllByRole("region").map((region) => region.querySelector("h2"));
    expect(titles.map((title) => title?.textContent)).toEqual([
      "PRs 0",
      "Decisions 0",
      "Actions 0",
      "On hold 2",
    ]);
    expect(screen.getByText("Nothing waits for you, 2 on hold.")).toBeTruthy();
    expect(tab()).toBe("Todo");
  });

  test("keeps empty Decisions when marks exist without any decision", async () => {
    const client = await withList((list) => ({
      ...list,
      items: list.items.filter((item) => item.needs !== "decision"),
    }));
    await show("todo-list", "todo", client);
    expect(card(/^Decisions/).getByText("Nothing waiting for you")).toBeTruthy();
    expect(
      screen.getByRole("region", { name: /^Decisions/ }).querySelector("h2")?.textContent,
    ).toBe("Decisions 0");
  });

  test("an empty list says nothing waits", async () => {
    await show("todo-list-empty");
    expect(screen.getAllByText("Nothing waiting for you")).toHaveLength(2);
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
    expect(tab()).toBe("Todo6 waiting for you");
    expect(waiting()).toEqual(["6", "2"]);
    const box = card(/^Waiting for you/);
    expect(texts(box).map((row) => row.match(/EX-\d+|#\d+/)?.[0])).toEqual([
      "EX-52",
      "#7",
      "EX-31",
      "#1",
      "EX-40",
    ]);
    expect(box.getByText("Oldest 5 of 6 · 1 on hold")).toBeTruthy();
    expect(screen.getByText(/^6 things wait for you ·/)).toBeTruthy();
  });

  test("with only parked items shows zero waiting and notes how many are on hold", async () => {
    await show("todo-list-parked", "home");
    expect(tab()).toBe("Todo");
    expect(waiting()).toEqual(["0", "0"]);
    const box = card(/^Waiting for you/);
    expect(box.getByText("Nothing waiting for you")).toBeTruthy();
    expect(box.getByText("2 on hold")).toBeTruthy();
  });

  test("marks every count as a lower bound when the list is incomplete", async () => {
    await show("todo-list-partial", "home");
    expect(tab()).toBe("Todo7+ waiting for you");
    expect(waiting()).toEqual(["7+", "2+"]);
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
    expect(waiting()).toEqual(["6", "2"]);
  });
});

test("selects no list from a failed or older work source", async () => {
  expect(selectList(null)).toBeNull();
  for (const state of ["error", "todo"] as const)
    expect(selectList(await fixtureClient(state).work(signal))).toBeNull();
});

test("an incomplete empty list cannot say that nothing waits", () => {
  expect(
    listSummary({
      items: [],
      onHold: [],
      snoozed: null,
      problems: [],
      hasMarks: false,
      total: { count: 0, complete: false },
    }),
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
    needs: null,
    askedBy: null,
    detail: null,
  };
  render(
    listItems(
      [{ item: { ...item, since }, group: "actions", onHold: false }],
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
