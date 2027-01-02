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

  const longReason = `Read proposals/example.md.\n${"Try the shortcut. ".repeat(40)}`;
  test.each([
    ["without detail", null],
    ["with the same detail", longReason],
  ])("shows a reason %s once and in full with its line breaks", async (_, detail) => {
    const client = await withList((list) => ({
      ...list,
      items: list.items.map((item) =>
        item.key === "EX-41" ? { ...item, needs: "confirm", reason: longReason, detail } : item,
      ),
    }));
    await show("todo-list", "todo", client);
    const group = card("To confirm");
    fireEvent.click(group.getByText("Example task with an unknown age"));
    const shown = group.getByText(/Try the shortcut/);
    expect(shown.textContent).toBe(longReason);
    expect(shown.className).toBe("ui-confirm-detail");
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

  test("folds bot pull requests into one closed line after active groups and keeps counts", async () => {
    await show("todo-list-bots");
    const titles = screen.getAllByRole("region").map((region) => region.querySelector("h2"));
    expect(titles.map((title) => title?.textContent)).toEqual([
      "PRs 2",
      "Decisions 2",
      "Actions 2",
      "On hold 1",
      "Snoozed 2",
    ]);
    const stats = [...document.querySelectorAll(".ui-pagehead .ui-stat")].map((stat) => [
      stat.querySelector(".ui-stat-label")?.textContent,
      stat.querySelector(".ui-stat-value")?.textContent,
    ]);
    expect(stats).toEqual([
      ["Waiting for you", "8"],
      ["PRs", "4"],
      ["Decisions", "2"],
      ["Actions", "2"],
    ]);
    expect(tab()).toBe("Todo8 waiting for you");
    expect(card(/^PRs/).queryByText(/Bump example-lib/)).toBeNull();

    const summary = screen.getByText("2 Dependabot updates");
    const disclosure = summary.closest("details");
    if (!disclosure) throw new Error("missing bot disclosure");
    expect(disclosure.open).toBe(false);

    const gridChildren = [...(disclosure.closest(".ui-grid")?.children ?? [])];
    const actionsIndex = gridChildren.findIndex(
      (el) => el.querySelector("h2")?.textContent === "Actions 2",
    );
    const botIndex = gridChildren.findIndex((el) => el.contains(disclosure));
    const onHoldIndex = gridChildren.findIndex(
      (el) => el.querySelector("h2")?.textContent === "On hold 1",
    );
    expect(botIndex).toBeGreaterThan(actionsIndex);
    expect(botIndex).toBeLessThan(onHoldIndex);

    fireEvent.click(summary);
    expect(disclosure.open).toBe(true);
    const botRows = within(disclosure);
    const link = botRows.getByRole("link", { name: /Bump example-lib from 1.2.0 to 1.3.0/ });
    expect(link.getAttribute("href")).toBe("https://github.com/example-owner/example-repo/pull/14");
    expect(botRows.getByText("waiting 2 d")).toBeTruthy();
    expect(
      botRows.getByRole("button", { name: "Not now: Bump example-lib from 1.2.0 to 1.3.0" }),
    ).toBeTruthy();
  });

  test("handles one bot update, two different bots, and non-pull items with bot set", async () => {
    const base = fixtureClient("todo-list");
    const res = await base.work(signal);
    if (!res.work.ok || !res.work.data.waitingForMaintainer) throw new Error("missing fixture");
    const samplePull = res.work.data.waitingForMaintainer.items.find(
      (item) => item.kind === "pull",
    );
    if (!samplePull) throw new Error("missing sample pull");

    const oneBot = await withList((list) => ({
      ...list,
      items: [
        ...list.items.map((item) => (item.key === "EX-40" ? { ...item, bot: "dependabot" } : item)),
        {
          ...samplePull,
          key: "example-owner/example-repo#20",
          title: "Bump example-pkg",
          bot: "dependabot",
        },
      ],
    }));
    await show("todo-list", "todo", oneBot);
    expect(screen.getByText("1 Dependabot update")).toBeTruthy();
    expect(card(/^Actions/).getByText("Example task with a web link")).toBeTruthy();
    cleanup();

    const twoBots = await withList((list) => ({
      ...list,
      items: [
        ...list.items,
        {
          ...samplePull,
          key: "example-owner/example-repo#21",
          title: "Bump a",
          bot: "dependabot",
        },
        {
          ...samplePull,
          key: "example-owner/example-repo#22",
          title: "Bump b",
          bot: "renovate",
        },
        {
          ...samplePull,
          key: "example-owner/example-repo#23",
          title: "Bump c",
          bot: "dependabot",
        },
      ],
    }));
    await show("todo-list", "todo", twoBots);
    expect(screen.getByText("3 bot updates (Dependabot, Renovate)")).toBeTruthy();
  });

  test("shows a bot-only note in the PRs card when only bot pull requests wait", async () => {
    const client = await withList((list) => ({
      ...list,
      items: list.items.map((item) =>
        item.kind === "pull" ? { ...item, bot: "dependabot" } : item,
      ),
    }));
    await show("todo-list", "todo", client);
    const prs = card(/^PRs/);
    expect(screen.getByRole("region", { name: /^PRs/ }).querySelector("h2")?.textContent).toBe(
      "PRs 0",
    );
    expect(prs.getByText("Only bot updates waiting below")).toBeTruthy();
    expect(prs.queryByText("Nothing waiting for you")).toBeNull();
    const prStat = [...document.querySelectorAll(".ui-pagehead .ui-stat")].find(
      (stat) => stat.querySelector(".ui-stat-label")?.textContent === "PRs",
    );
    expect(prStat?.querySelector(".ui-stat-value")?.textContent).toBe("2");
    expect(screen.getByText("2 Dependabot updates")).toBeTruthy();
    cleanup();

    const incompleteClient = await withList((list) => ({
      ...list,
      complete: false,
      items: list.items.map((item) =>
        item.kind === "pull" ? { ...item, bot: "dependabot" } : item,
      ),
    }));
    await show("todo-list", "todo", incompleteClient);
    expect(card(/^PRs/).getByText("Only bot updates in what could be read below")).toBeTruthy();
  });

  test("keeps an open bot line open across polls and when an item is put off into Snoozed", async () => {
    vi.useFakeTimers();
    try {
      const client = fixtureClient("todo-list-bots");
      const work = vi.fn(client.work);
      render(<AppScreen client={{ ...client, work }} view="todo" localNow={0} />);
      await act(async () => {});

      const summary = screen.getByText("2 Dependabot updates");
      const disclosure = summary.closest("details");
      if (!disclosure) throw new Error("missing bot disclosure");
      fireEvent.click(summary);
      expect(disclosure.open).toBe(true);

      await act(async () => {
        await vi.advanceTimersByTimeAsync(30_000);
      });
      expect(work).toHaveBeenCalledTimes(2);
      expect(disclosure.open).toBe(true);

      fireEvent.click(
        within(disclosure).getByRole("button", {
          name: "Not now: Bump example-lib from 1.2.0 to 1.3.0",
        }),
      );
      await act(async () => {});
      await act(async () => {
        await vi.advanceTimersByTimeAsync(1_500);
      });

      const updatedDisclosure = screen.getByText("1 Dependabot update").closest("details");
      if (!updatedDisclosure) throw new Error("missing updated disclosure");
      expect(updatedDisclosure.open).toBe(true);
      const snoozed = card(/^Snoozed/);
      expect(snoozed.getByText("Bump example-lib from 1.2.0 to 1.3.0")).toBeTruthy();

      fireEvent.click(
        within(updatedDisclosure).getByRole("button", {
          name: "Not now: Bump example-cli from 2.0.1 to 2.1.0",
        }),
      );
      await act(async () => {});
      await act(async () => {
        await vi.advanceTimersByTimeAsync(1_500);
      });
      expect(screen.queryByText(/Dependabot update/)).toBeNull();

      fireEvent.click(
        snoozed.getByRole("button", {
          name: "Undo: Bump example-lib from 1.2.0 to 1.3.0",
        }),
      );
      await act(async () => {});
      await act(async () => {
        await vi.advanceTimersByTimeAsync(1_500);
      });
      const returnedDisclosure = screen.getByText("1 Dependabot update").closest("details");
      expect(returnedDisclosure?.open).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  test("Home keeps its list and order when bot updates are present", async () => {
    await show("todo-list-bots", "home");
    expect(tab()).toBe("Todo8 waiting for you");
    const box = card(/^Waiting for you/);
    expect(texts(box).map((row) => row.match(/EX-\d+|#\d+/)?.[0])).toEqual([
      "EX-52",
      "#7",
      "EX-31",
      "#1",
      "#14",
    ]);
    expect(box.getByText("Oldest 5 of 8 · 1 on hold")).toBeTruthy();
    expect(box.queryByText(/Dependabot updates/)).toBeNull();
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
      onHoldCount: 0,
      groupTallies: {
        prs: { count: 0, complete: false },
        decisions: { count: 0, complete: false },
        actions: { count: 0, complete: false },
        confirm: { count: 0, complete: false },
      },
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
    bot: null,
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
