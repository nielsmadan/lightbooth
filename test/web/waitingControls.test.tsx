// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import type { WaitingAnswer } from "../../src/shared/api";
import { App, AppScreen } from "../../src/web/App";
import { ApiError, type Client, pageTokenOf } from "../../src/web/api";
import { fixtureClient } from "../../src/web/stories/fixtures";
import { fullTime, futureText } from "../../src/web/time";
import { ANSWER_SHOWN_MS, answerState, errorState } from "../../src/web/waitingControls";

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const reread = () => act(() => vi.advanceTimersByTimeAsync(ANSWER_SHOWN_MS));

type State = Parameters<typeof fixtureClient>[0];
const NOW = Date.parse("2026-01-01T12:00:00Z");
const PULL = "Example pull request 1";
const OTHER_PULL = "Example pull request from another author";
const UNTIL = "2026-01-02T09:00:00Z";
const SNOOZED: WaitingAnswer = { status: "snoozed", until: UNTIL };
const RETURN = futureText(Date.parse(UNTIL), NOW);

async function show(state: State, view: "todo" | "home" = "todo", client = fixtureClient(state)) {
  render(<AppScreen client={client} view={view} localNow={0} />);
  await act(async () => {});
}

const card = (name: RegExp | string) => within(screen.getByRole("region", { name }));
const press = async (name: string) => {
  const button = screen.getByRole("button", { name });
  button.focus();
  await act(async () => {
    fireEvent.click(button);
  });
  return button;
};
const tab = () => screen.getByRole("link", { name: /^Todo/ }).textContent;
const announced = () => document.querySelector("main > [role=status]")?.textContent;
const notNow = () => screen.queryAllByRole("button", { name: /^Not now: / });
const undo = () =>
  within(screen.getByRole("region", { name: "Snoozed" })).getAllByRole("button", {
    name: /^Undo: /,
    hidden: true,
  });

function heldClient(state: State = "todo-list-snooze") {
  const client = fixtureClient(state);
  let answer: (value: WaitingAnswer) => void = () => {};
  const snooze = vi.fn(
    () =>
      new Promise<WaitingAnswer>((resolve) => {
        answer = resolve;
      }),
  );
  const work = vi.fn(client.work);
  const held: Client = { ...client, work, waiting: { snooze, unsnooze: snooze } };
  return { held, snooze, work, answer: (value: WaitingAnswer) => act(async () => answer(value)) };
}

describe("Not now", () => {
  test("is offered on every waiting row, tasks and pulls alike", async () => {
    await show("todo-list-snooze");
    expect(notNow()).toHaveLength(7);
    expect(card(/^Pull requests/).getAllByRole("button", { name: /^Not now: / })).toHaveLength(2);
  });

  test("moves the item from the list to Snoozed and lowers the counts", async () => {
    await show("todo-list-snooze");
    expect(tab()).toBe("Todo7 waiting for you");
    await press(`Not now: ${PULL}`);
    await reread();
    expect(tab()).toBe("Todo6 waiting for you");
    expect(card(/^Pull requests/).queryByText(PULL)).toBeNull();
    expect(card("Snoozed").getByText(PULL)).toBeTruthy();
    expect(undo()).toHaveLength(3);
    expect(announced()).toBe(`${PULL}: Snoozed, back ${RETURN}`);
  });

  test("on Home puts the item off and shows the next one", async () => {
    await show("todo-list-snooze", "home");
    const box = card(/^Waiting for you/);
    expect(box.getAllByRole("button", { name: /^Not now: / })).toHaveLength(5);
    await press(`Not now: ${PULL}`);
    await reread();
    expect(tab()).toBe("Todo6 waiting for you");
    expect(box.getByText("Example task with an unknown age")).toBeTruthy();
  });

  test("is busy until the answer, then says until when, and ignores further presses", async () => {
    const { held, snooze, work, answer } = heldClient();
    await show("todo-list-snooze", "todo", held);
    const button = await press(`Not now: ${PULL}`);
    expect(button.textContent).toBe("Putting off…");
    expect(announced()).toBe(`${PULL}: Putting off…`);
    await act(() => vi.advanceTimersByTimeAsync(30_000));
    expect(work).toHaveBeenCalledTimes(2);
    expect(button.textContent).toBe("Putting off…");
    fireEvent.click(button);
    expect(snooze).toHaveBeenCalledTimes(1);
    work.mockImplementation(() => new Promise(() => {}));
    await answer(SNOOZED);
    expect(button.textContent).toBe(`Snoozed, back ${RETURN}`);
    expect(button.title).toBe(fullTime(Date.parse(UNTIL)));
    expect(work).toHaveBeenCalledTimes(2);
    fireEvent.click(button);
    expect(snooze).toHaveBeenCalledTimes(1);
    await reread();
    expect(work).toHaveBeenCalledTimes(3);
  });

  test("keeps the answer when a routine poll brings the old list meanwhile", async () => {
    const { held, work, answer } = heldClient();
    await show("todo-list-snooze", "todo", held);
    const button = await press(`Not now: ${PULL}`);
    await act(() => vi.advanceTimersByTimeAsync(29_500));
    await answer(SNOOZED);
    await act(() => vi.advanceTimersByTimeAsync(600));
    expect(work).toHaveBeenCalledTimes(2);
    expect(button.textContent).toBe(`Snoozed, back ${RETURN}`);
  });

  test("offers itself again when the refreshed list still holds the item", async () => {
    const { held, answer } = heldClient();
    await show("todo-list-snooze", "todo", held);
    const button = await press(`Not now: ${PULL}`);
    await answer(SNOOZED);
    await reread();
    expect(button.textContent).toBe("Not now");
  });

  test("keeps the focus on the page when the last row of a card leaves", async () => {
    await show("todo-list-snooze");
    await press("Not now: Example task blocked on an answer");
    await reread();
    expect(card(/^Blocked on you/).getByText("Nothing waiting for you")).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByRole("main"));
  });

  test("every answer stays for the full time when several items go one after another", async () => {
    await show("todo-list-snooze");
    await press(`Not now: ${OTHER_PULL}`);
    await act(() => vi.advanceTimersByTimeAsync(ANSWER_SHOWN_MS - 200));
    const second = await press(`Not now: ${PULL}`);
    await act(() => vi.advanceTimersByTimeAsync(ANSWER_SHOWN_MS - 200));
    expect(card(/^Pull requests/).getByText(PULL)).toBeTruthy();
    expect(second.textContent).toBe(`Snoozed, back ${RETURN}`);
    await reread();
    expect(tab()).toBe("Todo5 waiting for you");
  });

  test("a focused row keeps its own button when a row above it leaves", async () => {
    await show("todo-list-snooze");
    await press(`Not now: ${OTHER_PULL}`);
    const other = screen.getByRole("button", { name: `Not now: ${PULL}` });
    other.focus();
    await reread();
    expect(card(/^Pull requests/).queryByText(OTHER_PULL)).toBeNull();
    expect(document.activeElement).toBe(other);
    expect(other.getAttribute("aria-label")).toBe(`Not now: ${PULL}`);
  });

  test("the focus never moves on to the button of another item", async () => {
    await show("todo-list-snooze");
    await press(`Not now: ${OTHER_PULL}`);
    await reread();
    expect(document.activeElement).toBe(screen.getByRole("main"));
  });

  test("what happened to a press stays with the list it was pressed in", async () => {
    const { held, work, answer } = heldClient();
    await show("todo-list-snooze", "todo", held);
    await press(`Not now: ${PULL}`);
    const before = structuredClone(await work.mock.results[0]?.value);
    const moved = structuredClone(before);
    const list = moved.work.data.waitingForMaintainer;
    const item = list.items.find(({ title }: { title: string }) => title === PULL);
    list.items = list.items.filter((other: unknown) => other !== item);
    list.snoozed.push({ ...item, until: UNTIL });
    work.mockImplementation(async () => structuredClone(moved));
    await act(() => vi.advanceTimersByTimeAsync(30_000));
    const snoozedButton = () =>
      card("Snoozed").getByText(PULL).closest("li")?.querySelector(".ui-action");
    expect(snoozedButton()?.textContent).toBe("Putting off…");
    await answer({ status: "refused", reason: "list-unavailable" });
    expect(snoozedButton()?.textContent).toBe("Undo");
    await reread();
    work.mockImplementation(async () => structuredClone(before));
    await act(() => vi.advanceTimersByTimeAsync(30_000));
    const row = card(/^Pull requests/)
      .getByText(PULL)
      .closest("li");
    expect(row?.textContent).toContain("Not now");
    expect(row?.textContent).not.toContain("can't be read");
  });

  test("shows a refusal on its row and can be pressed again", async () => {
    await show("todo-list-refused");
    await press(`Not now: ${PULL}`);
    await reread();
    const row = card(/^Pull requests/)
      .getByText(PULL)
      .closest("li");
    expect(row?.textContent).toContain("This is no longer on the list.");
    expect(tab()).toBe("Todo7 waiting for you");
    expect(notNow()).toHaveLength(7);
  });

  test("shows a fault as a sentence with its raw text folded", async () => {
    await show("todo-list-fault");
    await press(`Not now: ${PULL}`);
    await reread();
    const row = card(/^Pull requests/)
      .getByText(PULL)
      .closest("li") as HTMLElement;
    expect(within(row).getByText("Could not put this off.")).toBeTruthy();
    const raw = within(row).getByText("502: Example snooze file is not writable");
    expect(raw.closest("details")?.open).toBe(false);
  });
});

describe("Snoozed", () => {
  test("is a closed group with its count and each return time", async () => {
    await show("todo-list-snooze");
    const group = card("Snoozed").getByText("Put off for now").closest("details");
    expect(group?.open).toBe(false);
    expect(screen.getByRole("region", { name: "Snoozed" }).querySelector("h2")?.textContent).toBe(
      "Snoozed 2",
    );
    expect(card("Snoozed").getAllByText(`back ${RETURN}`)).toHaveLength(2);
  });

  test("Undo brings an item back, and the empty group goes", async () => {
    await show("todo-list-snooze");
    fireEvent.click(card("Snoozed").getByText("Put off for now"));
    for (const button of ["Example pull request that can wait", "Example decision that can wait"]) {
      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: `Undo: ${button}`, hidden: true }));
      });
    }
    await reread();
    expect(tab()).toBe("Todo9 waiting for you");
    expect(screen.queryByRole("region", { name: "Snoozed" })).toBeNull();
  });
});

test("the page passes its token on to the write", async () => {
  const work = await fixtureClient("todo-list-snooze").work(new AbortController().signal);
  const fetched = vi.fn(async (url: string, _init?: RequestInit) =>
    Response.json(url.startsWith("/api/waiting/") ? SNOOZED : work),
  );
  vi.stubGlobal("fetch", fetched);
  document.head.innerHTML = '<meta name="lightbooth-page-token" content="example-token" />';
  window.location.hash = "#todo";
  try {
    render(<App />);
    await act(async () => {});
    await press(`Not now: ${PULL}`);
    const write = fetched.mock.calls.find(([url]) => url === "/api/waiting/snooze");
    expect(new Headers(write?.[1]?.headers).get("x-lightbooth-token")).toBe("example-token");
  } finally {
    document.head.innerHTML = "";
    window.location.hash = "";
    vi.unstubAllGlobals();
  }
});

describe("without the feature", () => {
  test.each(["todo", "home"] as const)(
    "an older Slime Mold gets no button and no group on %s",
    async (view) => {
      await show("todo-list", view);
      expect(
        card(view === "home" ? /^Waiting for you/ : /^Pull requests/).getByText(PULL),
      ).toBeTruthy();
      expect(notNow()).toEqual([]);
      expect(screen.queryByRole("region", { name: "Snoozed" })).toBeNull();
    },
  );

  test("switched off, snoozed items still show but nothing can be pressed", async () => {
    const client = { ...fixtureClient("todo-list-snooze"), waiting: null };
    await show("todo-list-snooze", "todo", client);
    expect(notNow()).toEqual([]);
    expect(card("Snoozed").getByText("Example decision that can wait")).toBeTruthy();
    expect(screen.queryAllByRole("button", { name: /^Undo/, hidden: true })).toEqual([]);
  });
});

test("an unknown refusal is folded behind a general sentence", () => {
  expect(answerState("snooze", { status: "refused", reason: "example-reason" }, NOW)).toEqual({
    kind: "problem",
    text: "Slime Mold refused this.",
    detail: "example-reason",
  });
});

test.each([
  ["snooze", new ApiError(403, "forbidden"), "This page is out of date. Reload it and try again."],
  ["snooze", new ApiError(404, "not found"), "This page is out of date. Reload it and try again."],
  ["snooze", new ApiError(409), "The list can't be read right now. Try again later."],
  ["snooze", new ApiError(410, "not in the list"), "This is no longer on the list."],
  ["unsnooze", new ApiError(410, "not in the list"), "This is no longer snoozed."],
  ["snooze", new ApiError(null), "Could not put this off."],
  ["unsnooze", new ApiError(502, "example"), "Could not bring this back."],
] as const)("%s failing with %s", (action, error, text) => {
  expect(errorState(action, error)).toMatchObject({ kind: "problem", text });
});

test.each([
  ['<meta name="lightbooth-page-token" content="example-token" />', "example-token"],
  ['<meta name="lightbooth-page-token" content="" />', null],
  ['<meta name="example" content="example-token" />', null],
])("reads the page token from %s", (head, token) => {
  const page = new DOMParser().parseFromString(`<head>${head}</head>`, "text/html");
  expect(pageTokenOf(page)).toBe(token);
});
