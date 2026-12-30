// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import type { WaitingAnswer, WaitingRefreshAnswer } from "../../src/shared/api";
import { App, AppScreen } from "../../src/web/App";
import { ApiError, type Client, pageTokenOf } from "../../src/web/api";
import { fixtureClient } from "../../src/web/stories/fixtures";
import { fullTime, futureText } from "../../src/web/time";
import {
  ANSWER_SHOWN_MS,
  answerState,
  errorState,
  REFRESH_DONE_MS,
  REFRESH_PROBLEM_MS,
  refreshAnswerState,
  refreshErrorState,
} from "../../src/web/waitingControls";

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
  let resolveRefresh: (value: WaitingRefreshAnswer) => void = () => {};
  let rejectRefresh: (error: unknown) => void = () => {};
  const snooze = vi.fn(
    () =>
      new Promise<WaitingAnswer>((resolve) => {
        answer = resolve;
      }),
  );
  const refresh = vi.fn(
    () =>
      new Promise<WaitingRefreshAnswer>((resolve, reject) => {
        resolveRefresh = resolve;
        rejectRefresh = reject;
      }),
  );
  const work = vi.fn(client.work);
  const pulls = vi.fn(client.pulls);
  const held: Client = {
    ...client,
    work,
    pulls,
    waiting: { snooze, unsnooze: snooze, answer: vi.fn(), refresh },
  };
  return {
    held,
    snooze,
    refresh,
    work,
    pulls,
    answer: (value: WaitingAnswer) => act(async () => answer(value)),
    finishRefresh: (value: WaitingRefreshAnswer) => act(async () => resolveRefresh(value)),
    failRefresh: (error: unknown) => act(async () => rejectRefresh(error)),
  };
}

describe("To confirm", () => {
  const title = "Try the keyboard shortcut";
  const note = "-Grüße\nZweite Zeile";
  const open = () => fireEvent.click(screen.getByText(title));
  const row = () => {
    const details = screen.getByText(title).closest("details");
    if (!details) throw new Error("missing confirmation");
    return details;
  };
  const field = () => within(row()).getByRole("textbox") as HTMLTextAreaElement;

  test("counts both items after Actions and shows the instructions as plain text", async () => {
    await show("todo-list-confirm");
    expect(
      screen.getAllByRole("region").map((region) => region.querySelector("h2")?.textContent),
    ).toEqual(["PRs 2", "Decisions 2", "Actions 2", "To confirm 2", "On hold 1", "Snoozed 2"]);
    expect(tab()).toBe("Todo8 waiting for you");
    expect(screen.getByText("8 things wait for you, 1 on hold.")).toBeTruthy();
    expect(row().open).toBe(false);
    open();
    expect(row().open).toBe(true);
    expect(card("To confirm").getByText(/Open the list/).textContent).toBe(
      "Open the list.\nPress <Esc> to close it.",
    );
    expect(card("To confirm").getByText(/Error hands it back to alpha/)).toBeTruthy();
    expect(field().labels?.[0]?.textContent).toBe(`Note (optional) for ${title}`);
    expect(card("To confirm").getByRole("button", { name: `Not now: ${title}` })).toBeTruthy();
    open();
    fireEvent.click(screen.getByText("Check the export"));
    expect(card("To confirm").getByText(/whoever looks after it/)).toBeTruthy();
  });

  test("Home lists the item with Not now and no form", async () => {
    await show("todo-list-confirm", "home");
    expect(card(/^Waiting for you/).getByText(title)).toBeTruthy();
    expect(screen.getByRole("button", { name: `Not now: ${title}` })).toBeTruthy();
    expect(screen.queryAllByRole("textbox", { hidden: true })).toEqual([]);
    expect(tab()).toBe("Todo8 waiting for you");
  });

  test("with controls off shows only what to try", async () => {
    await show("todo-list-confirm", "todo", {
      ...fixtureClient("todo-list-confirm"),
      waiting: null,
    });
    open();
    expect(card("To confirm").getByText(/Open the list/)).toBeTruthy();
    expect(card("To confirm").queryByRole("textbox")).toBeNull();
    expect(card("To confirm").queryAllByRole("button")).toEqual([]);
  });

  test("keeps the draft through closing, polling, snoozing and undo", async () => {
    await show("todo-list-confirm");
    open();
    fireEvent.change(field(), { target: { value: note } });
    open();
    expect(row().open).toBe(false);
    await act(() => vi.advanceTimersByTimeAsync(30_000));
    open();
    expect(field().value).toBe(note);
    await press(`Not now: ${title}`);
    await reread();
    fireEvent.click(card("Snoozed").getByText("Put off for now"));
    await press(`Undo: ${title}`);
    await reread();
    open();
    expect(field().value).toBe(note);
  });

  test("counts UTF-8 bytes and keeps the full draft when it is too long", async () => {
    const client = fixtureClient("todo-list-confirm");
    const waiting = client.waiting;
    if (!waiting) throw new Error("missing controls");
    waiting.answer = vi.fn();
    await show("todo-list-confirm", "todo", client);
    open();
    const text = "ü".repeat(2048);
    fireEvent.change(field(), { target: { value: `${text}x` } });
    expect(
      within(row()).getByText("4097 of 4096 bytes. Shorten your note to send it."),
    ).toBeTruthy();
    await press(`Confirm: ${title}`);
    await press(`Error: ${title}`);
    expect(waiting.answer).not.toHaveBeenCalled();
    expect(field().value).toBe(`${text}x`);
    fireEvent.change(field(), { target: { value: text } });
    expect(within(row()).getByText("4096 of 4096 bytes")).toBeTruthy();
    expect(
      screen.getByRole("button", { name: `Confirm: ${title}` }).getAttribute("aria-disabled"),
    ).toBeNull();
  });

  test("only sends once while busy and clears a recorded draft when the row leaves", async () => {
    const client = fixtureClient("todo-list-confirm");
    const waiting = client.waiting;
    if (!waiting) throw new Error("missing controls");
    const record = waiting.answer;
    let finish = () => {};
    waiting.answer = vi.fn(async (key, outcome, text) => {
      await new Promise<void>((resolve) => {
        finish = resolve;
      });
      return record(key, outcome, text);
    });
    await show("todo-list-confirm", "todo", client);
    open();
    fireEvent.change(field(), { target: { value: note } });
    const button = await press(`Confirm: ${title}`);
    const error = screen.getByRole("button", { name: `Error: ${title}` });
    expect([button, error].map((el) => el.getAttribute("aria-disabled"))).toEqual(["true", "true"]);
    expect(announced()).toBe(`${title}: Recording answer…`);
    fireEvent.click(button);
    fireEvent.click(error);
    expect(vi.mocked(waiting.answer).mock.calls).toEqual([["EX-71", "confirm", note]]);
    expect(field().value).toBe(note);
    await act(async () => finish());
    expect(announced()).toBe(`${title}: Task closed`);
    expect(field().value).toBe("");
    await reread();
    expect(document.activeElement).toBe(screen.getByRole("main"));
    expect(tab()).toBe("Todo7 waiting for you");
    fireEvent.click(screen.getByText("Check the export"));
    await press("Error: Check the export");
    expect(waiting.answer).toHaveBeenLastCalledWith("EX-72", "error", "");
    await act(async () => finish());
    await reread();
    expect(tab()).toBe("Todo6 waiting for you");
    expect(screen.queryByText("To confirm")).toBeNull();
  });

  test("keeps the recorded answer locked on a stale read until the next fresh list", async () => {
    const client = fixtureClient("todo-list-confirm");
    const initial = await client.work(new AbortController().signal);
    if (!initial.work.ok) throw new Error("missing fixture");
    const stale = {
      ...initial,
      work: {
        ...initial.work,
        stale: {
          source: "slimemold" as const,
          command: "slimemold work",
          message: "Example failure",
        },
      },
    };
    client.work = vi.fn(client.work).mockResolvedValueOnce(initial).mockResolvedValueOnce(stale);
    await show("todo-list-confirm", "todo", client);
    open();
    await press(`Confirm: ${title}`);
    await reread();
    expect(field().readOnly).toBe(true);
    expect(
      screen.getByRole("button", { name: `Error: ${title}` }).getAttribute("aria-disabled"),
    ).toBe("true");
    expect(within(row()).getByText("Task closed")).toBeTruthy();
    await act(() => vi.advanceTimersByTimeAsync(30_000));
    expect(tab()).toBe("Todo7 waiting for you");
    expect(screen.queryByText(title)).toBeNull();
  });

  test("Home disables Not now while an answer is on its way", async () => {
    const client = fixtureClient("todo-list-confirm");
    const waiting = client.waiting;
    if (!waiting) throw new Error("missing controls");
    waiting.answer = vi.fn(() => new Promise<never>(() => {}));
    waiting.snooze = vi.fn(waiting.snooze);
    const { rerender } = render(<AppScreen client={client} view="todo" localNow={0} />);
    await act(async () => {});
    open();
    await press(`Confirm: ${title}`);
    rerender(<AppScreen client={client} view="home" localNow={0} />);
    const button = screen.getByRole("button", { name: `Not now: ${title}` });
    expect(button.getAttribute("aria-disabled")).toBe("true");
    fireEvent.click(button);
    expect(waiting.snooze).not.toHaveBeenCalled();
  });

  test("keeps an error note and lets the next answer replace it", async () => {
    const client = fixtureClient("todo-list-confirm");
    const waiting = client.waiting;
    if (!waiting) throw new Error("missing controls");
    const failure = {
      status: "error",
      error: "answer-command-failed",
      id: "example-answer",
    } as const;
    waiting.answer = vi
      .fn(waiting.answer)
      .mockRejectedValueOnce(new ApiError(502, failure.error, failure));
    await show("todo-list-confirm", "todo", client);
    open();
    fireEvent.change(field(), { target: { value: note } });
    await press(`Confirm: ${title}`);
    await reread();
    expect(field().value).toBe(note);
    expect(
      card("To confirm").getByText("The command that records answers failed. You can try again."),
    ).toBeTruthy();
    fireEvent.change(field(), { target: { value: "The shortcut failed." } });
    await press(`Error: ${title}`);
    expect(waiting.answer).toHaveBeenLastCalledWith("EX-71", "error", "The shortcut failed.");
    await reread();
    expect(tab()).toBe("Todo7 waiting for you");
  });

  test("a missing recipient still records the answer and leaves a visible notice", async () => {
    const client = fixtureClient("todo-list-confirm");
    const waiting = client.waiting;
    if (!waiting) throw new Error("missing controls");
    const send = waiting.answer;
    waiting.answer = vi.fn(async (key, outcome, text) => ({
      ...(await send(key, outcome, text)),
      notification: "no-recipient",
    }));
    await show("todo-list-confirm", "todo", client);
    open();
    fireEvent.change(field(), { target: { value: note } });
    await press(`Error: ${title}`);
    expect(field().value).toBe("");
    expect(announced()).toBe(`${title}: Answer recorded. Nobody was told.`);
    await reread();
    expect(
      screen.getByText(`${title}: Answer recorded. Nobody was told.`, { selector: "strong" }),
    ).toBeTruthy();
    expect(tab()).toBe("Todo7 waiting for you");
    expect(waiting.answer).toHaveBeenCalledTimes(1);
  });

  test("keeps separate notices through overlapping answers and another write", async () => {
    const client = fixtureClient("todo-list-confirm");
    const waiting = client.waiting;
    if (!waiting) throw new Error("missing controls");
    const send = waiting.answer;
    const finish = new Map<string, () => void>();
    waiting.answer = async (key, outcome, text) => {
      await new Promise<void>((resolve) => finish.set(key, resolve));
      return { ...(await send(key, outcome, text)), notification: "no-recipient" };
    };
    await show("todo-list-confirm", "todo", client);
    open();
    fireEvent.click(screen.getByText("Check the export"));
    await press(`Error: ${title}`);
    await press("Error: Check the export");
    await act(async () => finish.get("EX-72")?.());
    await act(async () => finish.get("EX-71")?.());
    await press(`Not now: ${PULL}`);
    await reread();
    const dismiss = screen.getAllByRole("button", { name: /^Dismiss:/ });
    expect(dismiss).toHaveLength(2);
    await press(`Dismiss: ${title}: Answer recorded. Nobody was told.`);
    expect(
      screen.getByRole("button", {
        name: "Dismiss: Check the export: Answer recorded. Nobody was told.",
      }),
    ).toBeTruthy();
    expect(screen.getAllByRole("button", { name: /^Dismiss:/ })).toHaveLength(1);
  });

  test.each([
    ["sent", "Task handed back. The agent was told."],
    ["pending", "Task handed back. The agent will be told later."],
    ["recipient-removed", "Task handed back. The agent will be told later."],
    ["paused", "Task handed back. The agent will be told later."],
    ["restart-window", "Task handed back. The agent will be told later."],
    ["provider-out", "Task handed back. The agent will be told later."],
    ["provider-record-unreadable", "Task handed back. The agent will be told later."],
    ["example-unknown", "Answer recorded."],
  ])("treats notification %s as recorded", (notification, text) => {
    expect(
      answerState("answer", { status: "answered", outcome: "error", notification }, NOW),
    ).toEqual({ kind: "done", text });
  });

  test.each([
    ["unknown-key", "This item is no longer waiting for confirmation."],
    ["not-confirm", "This item is no longer waiting for confirmation."],
    ["list-unavailable", "The list can't be read right now. Try again later."],
    ["no-answer-command", "Slime Mold has no command configured to record answers."],
    ["text-too-long", "Shorten your note to 4096 bytes or less."],
    ["invalid-utf8", "The note could not be read as UTF-8."],
  ])("explains the refusal %s", (reason, text) => {
    expect(answerState("answer", { status: "refused", reason }, NOW)).toEqual({
      kind: "problem",
      text,
      detail: null,
    });
  });

  test.each([
    ["stdin-unreadable", "Slime Mold could not read your note."],
    ["answer-state-unavailable", "Slime Mold could not check the answer status."],
    ["answer-command-unavailable", "The command that records answers is unavailable."],
    ["answer-command-failed", "The command that records answers failed."],
    ["answer-command-timeout", "The command that records answers timed out."],
  ])("explains the command error %s", (error, message) => {
    const failure = new ApiError(502, error, { status: "error", error });
    expect(errorState("answer", failure)).toEqual({
      kind: "problem",
      text: `${message} You can try again.`,
      detail: null,
    });
  });

  test.each([new ApiError(null), new ApiError(502, "timed out after 45000 ms")])(
    "allows retry after %s",
    (error) => {
      expect(errorState("answer", error)).toMatchObject({
        kind: "problem",
        text: "Could not record your answer. You can try again.",
      });
    },
  );

  test("keeps the note through a refusal, a failed save and an old command", async () => {
    const client = fixtureClient("todo-list-confirm");
    const waiting = client.waiting;
    if (!waiting) throw new Error("missing controls");
    waiting.answer = vi
      .fn<NonNullable<Client["waiting"]>["answer"]>()
      .mockResolvedValueOnce({ status: "refused", reason: "constructor" })
      .mockRejectedValueOnce(new ApiError(502, "Example error"))
      .mockRejectedValueOnce(new ApiError(501));
    await show("todo-list-confirm", "todo", client);
    open();
    fireEvent.change(field(), { target: { value: note } });
    for (const message of [
      "Slime Mold refused this.",
      "Could not record your answer. You can try again.",
      "This Slime Mold is too old to record answers.",
    ]) {
      await press(`Error: ${title}`);
      await reread();
      expect(field().value).toBe(note);
      expect(card("To confirm").getByText(message)).toBeTruthy();
    }
    expect(waiting.answer).toHaveBeenCalledTimes(3);
  });
});

describe("Not now", () => {
  test("is offered on every waiting row, tasks and pulls alike", async () => {
    await show("todo-list-snooze");
    expect(notNow()).toHaveLength(7);
    expect(card(/^PRs/).getAllByRole("button", { name: /^Not now: / })).toHaveLength(2);
  });

  test("moves the item from the list to Snoozed and lowers the counts", async () => {
    await show("todo-list-snooze");
    expect(tab()).toBe("Todo6 waiting for you");
    await press(`Not now: ${PULL}`);
    await reread();
    expect(tab()).toBe("Todo5 waiting for you");
    expect(card(/^PRs/).queryByText(PULL)).toBeNull();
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
    expect(tab()).toBe("Todo5 waiting for you");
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
    await press("Not now: Example decision with a proposal");
    await reread();
    expect(card(/^Decisions/).getByText("Nothing waiting for you")).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByRole("main"));
  });

  test("every answer stays for the full time when several items go one after another", async () => {
    await show("todo-list-snooze");
    await press(`Not now: ${OTHER_PULL}`);
    await act(() => vi.advanceTimersByTimeAsync(ANSWER_SHOWN_MS - 200));
    const second = await press(`Not now: ${PULL}`);
    await act(() => vi.advanceTimersByTimeAsync(ANSWER_SHOWN_MS - 200));
    expect(card(/^PRs/).getByText(PULL)).toBeTruthy();
    expect(second.textContent).toBe(`Snoozed, back ${RETURN}`);
    await reread();
    expect(tab()).toBe("Todo4 waiting for you");
  });

  test("a focused row keeps its own button when a row above it leaves", async () => {
    await show("todo-list-snooze");
    await press(`Not now: ${OTHER_PULL}`);
    const other = screen.getByRole("button", { name: `Not now: ${PULL}` });
    other.focus();
    await reread();
    expect(card(/^PRs/).queryByText(OTHER_PULL)).toBeNull();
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
    const row = card(/^PRs/).getByText(PULL).closest("li");
    expect(row?.textContent).toContain("Not now");
    expect(row?.textContent).not.toContain("can't be read");
  });

  test("shows a refusal on its row and can be pressed again", async () => {
    await show("todo-list-refused");
    await press(`Not now: ${PULL}`);
    await reread();
    const row = card(/^PRs/).getByText(PULL).closest("li");
    expect(row?.textContent).toContain("This is no longer on the list.");
    expect(tab()).toBe("Todo6 waiting for you");
    expect(notNow()).toHaveLength(7);
  });

  test("shows a fault as a sentence with its raw text folded", async () => {
    await show("todo-list-fault");
    await press(`Not now: ${PULL}`);
    await reread();
    const row = card(/^PRs/).getByText(PULL).closest("li") as HTMLElement;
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
    expect(tab()).toBe("Todo8 waiting for you");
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
      expect(card(view === "home" ? /^Waiting for you/ : /^PRs/).getByText(PULL)).toBeTruthy();
      expect(notNow()).toEqual([]);
      expect(screen.queryByRole("region", { name: "Snoozed" })).toBeNull();
    },
  );

  test("switched off, snoozed items still show but nothing can be pressed", async () => {
    const client = { ...fixtureClient("todo-list-snooze"), waiting: null };
    await show("todo-list-snooze", "todo", client);
    expect(notNow()).toEqual([]);
    expect(screen.queryByRole("button", { name: /^Refresh/ })).toBeNull();
    expect(card("Snoozed").getByText("Example decision that can wait")).toBeTruthy();
    expect(screen.queryAllByRole("button", { name: /^Undo/, hidden: true })).toEqual([]);
  });
});

describe("Refresh", () => {
  const REFRESHED: WaitingRefreshAnswer = {
    status: "refreshed",
    refreshedAt: "2026-01-01T12:00:00Z",
    complete: true,
    problems: [],
  };

  test("is shown on Todo, disables while running, announces result and re-reads work and pulls", async () => {
    const { held, refresh, work, pulls, finishRefresh } = heldClient();
    await show("todo-list-snooze", "todo", held);
    expect([work.mock.calls.length, pulls.mock.calls.length]).toEqual([1, 1]);

    const button = await press("Refresh");
    expect(button.getAttribute("aria-disabled")).toBe("true");
    expect(button.getAttribute("aria-busy")).toBe("true");
    expect(screen.getByRole("button", { name: "Refreshing…" })).toBe(button);
    expect(announced()).toBe("Refreshing waiting list…");

    fireEvent.click(button);
    expect(refresh).toHaveBeenCalledTimes(1);

    await finishRefresh(REFRESHED);
    expect(button.getAttribute("aria-disabled")).toBeNull();
    expect(screen.getByRole("button", { name: "Refreshed" })).toBe(button);
    expect(announced()).toBe("Waiting list refreshed.");
    expect([work.mock.calls.length, pulls.mock.calls.length]).toEqual([2, 2]);

    await act(() => vi.advanceTimersByTimeAsync(REFRESH_DONE_MS - 1));
    expect(screen.getByRole("button", { name: "Refreshed" })).toBe(button);
    await act(() => vi.advanceTimersByTimeAsync(1));
    expect(screen.getByRole("button", { name: "Refresh" })).toBe(button);
  });

  test("can be pressed again immediately while showing Refreshed", async () => {
    const { held, refresh, finishRefresh } = heldClient();
    await show("todo-list-snooze", "todo", held);
    const button = await press("Refresh");
    await finishRefresh(REFRESHED);
    expect(screen.getByRole("button", { name: "Refreshed" })).toBe(button);
    await act(async () => {
      fireEvent.click(button);
    });
    expect(refresh).toHaveBeenCalledTimes(2);
    expect(screen.getByRole("button", { name: "Refreshing…" })).toBe(button);
  });

  test("clears a refresh note after 60 s and restarts the timer on a new press", async () => {
    const { held, finishRefresh } = heldClient();
    await show("todo-list-snooze", "todo", held);
    await press("Refresh");
    await finishRefresh({ status: "pending", reason: "still-running" });
    expect(document.querySelector(".ui-note")?.textContent).toContain("still running");

    await act(() => vi.advanceTimersByTimeAsync(REFRESH_PROBLEM_MS - 5000));
    expect(document.querySelector(".ui-note")).not.toBeNull();

    await press("Refresh");
    expect(document.querySelector(".ui-note")).toBeNull();
    await finishRefresh({ status: "pending", reason: "not-picked-up" });
    expect(document.querySelector(".ui-note")?.textContent).toContain("No service picked up");

    await act(() => vi.advanceTimersByTimeAsync(REFRESH_PROBLEM_MS - 1));
    expect(document.querySelector(".ui-note")).not.toBeNull();
    await act(() => vi.advanceTimersByTimeAsync(1));
    expect(document.querySelector(".ui-note")).toBeNull();
  });

  test("is not shown on Home", async () => {
    await show("todo-list-snooze", "home");
    expect(screen.queryByRole("button", { name: /^Refresh/ })).toBeNull();
  });

  test("an incomplete refresh is shown as a warning with problems folded", async () => {
    const { held, work, pulls, finishRefresh } = heldClient();
    await show("todo-list-snooze", "todo", held);
    await press("Refresh");
    await finishRefresh({
      status: "refreshed",
      refreshedAt: "2026-01-01T12:00:00Z",
      complete: false,
      problems: ["Example GitHub error"],
    });
    const note = document.querySelector(".ui-note") as HTMLElement;
    expect(within(note).getByText("Refreshed, but some sources could not be read.")).toBeTruthy();
    const raw = within(note).getByText("Example GitHub error");
    expect(raw.closest("details")?.open).toBe(false);
    expect(announced()).toBe("Refreshed, but some sources could not be read.");
    expect([work.mock.calls.length, pulls.mock.calls.length]).toEqual([2, 2]);
  });

  test("a failure keeps the old list and folds the raw text", async () => {
    const { held, work, pulls, failRefresh } = heldClient();
    await show("todo-list-snooze", "todo", held);
    await press("Refresh");
    await failRefresh(new ApiError(501, "invalid choice: 'refresh'"));
    const note = document.querySelector(".ui-note") as HTMLElement;
    expect(within(note).getByText("This Slime Mold is too old to refresh the list.")).toBeTruthy();
    const raw = within(note).getByText("501: invalid choice: 'refresh'");
    expect(raw.closest("details")?.open).toBe(false);
    expect(announced()).toBe("This Slime Mold is too old to refresh the list.");
    expect(card(/^PRs/).getByText(PULL)).toBeTruthy();
    expect([work.mock.calls.length, pulls.mock.calls.length]).toEqual([2, 2]);
  });

  test("does not disturb a row that is busy with Not now", async () => {
    const { held, finishRefresh } = heldClient();
    await show("todo-list-snooze", "todo", held);
    const rowButton = await press(`Not now: ${PULL}`);
    expect(rowButton.textContent).toBe("Putting off…");
    await press("Refresh");
    await finishRefresh(REFRESHED);
    expect(rowButton.textContent).toBe("Putting off…");
  });

  test.each([
    ["finishes", (held: ReturnType<typeof heldClient>) => held.finishRefresh(REFRESHED)],
    ["fails", (held: ReturnType<typeof heldClient>) => held.failRefresh(new ApiError(502))],
  ])("keeps a note being typed for Confirm or Error when it %s", async (_name, end) => {
    const title = "Try the keyboard shortcut";
    const client = heldClient("todo-list-confirm");
    await show("todo-list-confirm", "todo", client.held);
    fireEvent.click(screen.getByText(title));
    const note = () =>
      screen.getByRole<HTMLTextAreaElement>("textbox", { name: /Try the keyboard shortcut$/ });
    const field = note();
    fireEvent.change(field, { target: { value: "Half a sent" } });
    await press("Refresh");
    field.focus();
    fireEvent.change(field, { target: { value: "Half a sentence" } });
    await end(client);
    expect(client.work).toHaveBeenCalledTimes(2);
    expect(note()).toBe(field);
    expect(field.value).toBe("Half a sentence");
    expect(field.closest("details")?.open).toBe(true);
    expect(document.activeElement).toBe(field);
  });

  test("the page passes its token on to refresh with no body", async () => {
    const work = await fixtureClient("todo-list-snooze").work(new AbortController().signal);
    const fetched = vi.fn(async (url: string, _init?: RequestInit) =>
      Response.json(url === "/api/waiting/refresh" ? REFRESHED : work),
    );
    vi.stubGlobal("fetch", fetched);
    document.head.innerHTML = '<meta name="lightbooth-page-token" content="example-token" />';
    window.location.hash = "#todo";
    try {
      render(<App />);
      await act(async () => {});
      await press("Refresh");
      const write = fetched.mock.calls.find(([url]) => url === "/api/waiting/refresh");
      expect(new Headers(write?.[1]?.headers).get("x-lightbooth-token")).toBe("example-token");
      expect(write?.[1]?.body).toBeUndefined();
    } finally {
      document.head.innerHTML = "";
      window.location.hash = "";
      vi.unstubAllGlobals();
    }
  });

  test.each([
    [
      { status: "pending", reason: "not-picked-up" } as WaitingRefreshAnswer,
      { kind: "problem", text: "No service picked up the refresh request.", detail: null },
    ],
    [
      { status: "pending", reason: "still-running" } as WaitingRefreshAnswer,
      {
        kind: "problem",
        text: "A refresh is still running. The list will update shortly.",
        detail: null,
      },
    ],
    [
      { status: "pending", reason: "example-reason" } as WaitingRefreshAnswer,
      {
        kind: "problem",
        text: "Could not finish refreshing the list.",
        detail: "example-reason",
      },
    ],
    [
      { status: "refused", reason: "not-configured" } as WaitingRefreshAnswer,
      { kind: "problem", text: "Refresh is not configured in Slime Mold.", detail: null },
    ],
    [
      { status: "refused", reason: "example-reason" } as WaitingRefreshAnswer,
      { kind: "problem", text: "Slime Mold refused the refresh.", detail: "example-reason" },
    ],
    [
      { status: "example-unknown" } as unknown as WaitingRefreshAnswer,
      {
        kind: "problem",
        text: "Could not refresh the list.",
        detail: '{"status":"example-unknown"}',
      },
    ],
  ])("maps answer %j", (answer, expected) => {
    expect(refreshAnswerState(answer)).toEqual(expected);
  });

  test.each([
    [new ApiError(403, "forbidden"), "This page is out of date. Reload it and try again."],
    [new ApiError(404, "not found"), "This page is out of date. Reload it and try again."],
    [new ApiError(501, "usage"), "This Slime Mold is too old to refresh the list."],
    [new ApiError(502, "example"), "Could not refresh the list."],
    [new ApiError(null), "Could not refresh the list."],
  ] as const)("maps error %s", (error, text) => {
    expect(refreshErrorState(error)).toMatchObject({ kind: "problem", text });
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
