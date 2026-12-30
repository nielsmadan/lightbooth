import { useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  type ConfirmationResult,
  MAX_ANSWER_BYTES,
  type PullsResponse,
  type WaitingActionName,
  type WaitingAnswer,
  type WaitingOutcome,
  type WaitingRefreshAnswer,
  type WorkResponse,
} from "../shared/api";
import { ApiError, describeError, type WaitingClient } from "./api";
import { nowOf } from "./shell";
import { fullTime, futureText, instantMs } from "./time";
import { selectList, type WaitingEntry, type WaitingList } from "./todo";
import type { Poll } from "./usePoll";

// Long enough to read the answer before the refreshed list moves the row.
export const ANSWER_SHOWN_MS = 1200;
export const REFRESH_DONE_MS = 2000;
export const REFRESH_PROBLEM_MS = 60_000;

export type ActionState =
  | { kind: "busy"; text: string }
  | { kind: "done"; text: string; title?: string; notice?: boolean }
  | { kind: "problem"; text: string; detail: string | null };

type RowAction = WaitingActionName | "answer";
type Entry = { action: RowAction; state: ActionState; held: boolean };
type Entries = ReadonlyMap<string, Entry>;

export interface Confirmation {
  text: string;
  change(text: string): void;
  send(outcome: WaitingOutcome): void;
}

export interface WaitingControls {
  canSnooze: boolean;
  notices: ReadonlyMap<string, string>;
  dismiss(key: string): void;
  confirmation(item: WaitingEntry): Confirmation;
  stateOf(action: RowAction, key: string): ActionState | null;
  press(action: WaitingActionName, item: Pick<WaitingEntry, "key" | "title">): void;
}

export interface WaitingRefresh {
  state: ActionState | null;
  press(): void;
}

const WORDS = {
  answer: {
    busy: "Recording answer…",
    gone: "This item is no longer waiting for confirmation.",
    failed: "Could not record your answer.",
  },
  snooze: {
    busy: "Putting off…",
    gone: "This is no longer on the list.",
    failed: "Could not put this off.",
  },
  unsnooze: {
    busy: "Bringing back…",
    gone: "This is no longer snoozed.",
    failed: "Could not bring this back.",
  },
} as const satisfies Record<RowAction, object>;

const UNAVAILABLE = "The list can't be read right now. Try again later.";
const RETRY = "You can try again.";
const REFUSALS: Partial<Record<string, string>> = {
  "not-confirm": WORDS.answer.gone,
  "no-answer-command": "Slime Mold has no command configured to record answers.",
  "text-too-long": `Shorten your note to ${MAX_ANSWER_BYTES} bytes or less.`,
  "invalid-utf8": "The note could not be read as UTF-8.",
  "until-past": "The return time has already passed. Try again.",
  "until-too-far": "The return time is too far away.",
  "list-unavailable": UNAVAILABLE,
};

const FAILURES: Partial<Record<string, string>> = {
  "stdin-unreadable": "Slime Mold could not read your note.",
  "answer-state-unavailable": "Slime Mold could not check the answer status.",
  "answer-command-unavailable": "The command that records answers is unavailable.",
  "answer-command-failed": "The command that records answers failed.",
  "answer-command-timeout": "The command that records answers timed out.",
};

const problem = (text: string, detail: string | null = null): ActionState => ({
  kind: "problem",
  text,
  detail,
});

export const busyState = (action: RowAction): ActionState => ({
  kind: "busy",
  text: WORDS[action].busy,
});

export const refreshBusyState = (): ActionState => ({
  kind: "busy",
  text: "Refreshing…",
});

export function refreshAnswerState(answer: WaitingRefreshAnswer): ActionState {
  switch (answer.status) {
    case "refreshed":
      if (answer.complete) return { kind: "done", text: "Waiting list refreshed." };
      return problem(
        "Refreshed, but some sources could not be read.",
        answer.problems.join("\n") || null,
      );
    case "pending":
      if (answer.reason === "not-picked-up") {
        return problem("No service picked up the refresh request.");
      }
      if (answer.reason === "still-running") {
        return problem("A refresh is still running. The list will update shortly.");
      }
      return problem("Could not finish refreshing the list.", answer.reason);
    case "refused":
      if (answer.reason === "not-configured") {
        return problem("Refresh is not configured in Slime Mold.");
      }
      return problem("Slime Mold refused the refresh.", answer.reason);
    default:
      return problem("Could not refresh the list.", JSON.stringify(answer));
  }
}

export function refreshErrorState(error: unknown): ActionState {
  switch (error instanceof ApiError ? error.status : null) {
    case 403:
    case 404:
      return problem("This page is out of date. Reload it and try again.", describeError(error));
    case 501:
      return problem("This Slime Mold is too old to refresh the list.", describeError(error));
    default:
      return problem("Could not refresh the list.", describeError(error));
  }
}

export function answerState(
  action: RowAction,
  answer: WaitingAnswer | ConfirmationResult,
  now: number,
): ActionState {
  switch (answer.status) {
    case "answered": {
      if (answer.outcome === "confirm") return { kind: "done", text: "Task closed" };
      switch (answer.notification) {
        case "sent":
          return { kind: "done", text: "Task handed back. The agent was told." };
        case "no-recipient":
          return { kind: "done", text: "Answer recorded. Nobody was told.", notice: true };
        case "pending":
        case "recipient-removed":
        case "paused":
        case "restart-window":
        case "provider-out":
        case "provider-record-unreadable":
          return { kind: "done", text: "Task handed back. The agent will be told later." };
        default:
          return { kind: "done", text: "Answer recorded." };
      }
    }
    case "snoozed": {
      const until = instantMs(answer.until);
      return until === null
        ? { kind: "done", text: "Snoozed, back at an unknown time" }
        : {
            kind: "done",
            text: `Snoozed, back ${futureText(until, now)}`,
            title: fullTime(until),
          };
    }
    case "unsnoozed":
    case "not-snoozed":
      return { kind: "done", text: "Back on the list" };
    case "refused": {
      if (answer.reason === "unknown-key") return problem(WORDS[action].gone);
      const known = Object.hasOwn(REFUSALS, answer.reason) ? REFUSALS[answer.reason] : null;
      return known ? problem(known) : problem("Slime Mold refused this.", answer.reason);
    }
  }
}

export function errorState(action: RowAction, error: unknown): ActionState {
  if (action === "answer") {
    const failure = error instanceof ApiError ? error.confirmation : null;
    if (failure) {
      const message = Object.hasOwn(FAILURES, failure.error) ? FAILURES[failure.error] : null;
      const text = message ?? WORDS.answer.failed;
      return problem(`${text} ${RETRY}`, message ? null : failure.error);
    }
    if (
      !(error instanceof ApiError) ||
      error.status === null ||
      (error.status >= 500 && error.status !== 501)
    ) {
      return problem(`${WORDS.answer.failed} ${RETRY}`, describeError(error));
    }
  }
  switch (error instanceof ApiError ? error.status : null) {
    case 403:
    case 404:
      return problem("This page is out of date. Reload it and try again.", describeError(error));
    case 409:
      return problem(UNAVAILABLE);
    case 410:
      return problem(WORDS[action].gone);
    case 501:
      if (action === "answer") return problem("This Slime Mold is too old to record answers.");
      return problem(WORDS[action].failed, describeError(error));
    default:
      return problem(WORDS[action].failed, describeError(error));
  }
}

const released = (entries: Entries): Entries =>
  new Map([...entries].map(([key, entry]) => [key, { ...entry, held: false }]));

function withoutKey(values: ReadonlyMap<string, string>, key: string) {
  const next = new Map(values);
  next.delete(key);
  return next;
}

function stillShown(entries: Entries, list: WaitingList, stale: boolean): Entries {
  const keys = {
    answer: new Set(
      list.items.filter(({ group }) => group === "confirm").map(({ item }) => item.key),
    ),
    snooze: new Set(list.items.map(({ item }) => item.key)),
    unsnooze: new Set(list.snoozed?.map(({ key }) => key)),
  };
  const kept = [...entries].filter(
    ([key, { action, state, held }]) =>
      state.kind === "busy" ||
      held ||
      (state.kind === "problem" && keys[action].has(key)) ||
      (action === "answer" && state.kind === "done" && stale && keys.answer.has(key)),
  );
  return kept.length === entries.size ? entries : new Map(kept);
}

export function useWaitingControls(
  client: WaitingClient | null,
  work: Poll<WorkResponse>,
  localNow: number,
  onAnnounce?: (text: string) => void,
): WaitingControls | null {
  const [entries, setEntries] = useState<Entries>(new Map());
  const [notices, setNotices] = useState<ReadonlyMap<string, string>>(new Map());
  const [drafts, setDrafts] = useState<ReadonlyMap<string, string>>(new Map());
  const pending = useRef(new Set<string>());
  const settled = useRef<ReturnType<typeof setTimeout>>(undefined);
  const { data, refresh } = work;

  useEffect(() => () => clearTimeout(settled.current), []);

  useLayoutEffect(() => {
    const list = selectList(data);
    const stale = Boolean(data?.work?.ok && data.work.stale);
    if (list) setEntries((previous) => stillShown(previous, list, stale));
  }, [data]);

  const list = selectList(data);
  if (client === null || !list) return null;

  const run = (
    action: RowAction,
    { key, title }: Pick<WaitingEntry, "key" | "title">,
    write: () => Promise<WaitingAnswer | ConfirmationResult>,
  ) => {
    const current = entries.get(key);
    if (pending.current.has(key) || current?.state.kind === "done") return;
    pending.current.add(key);
    const put = (entry: Entry) => {
      setEntries((previous) => new Map(previous).set(key, entry));
      const message = `${title}: ${entry.state.text}`;
      if (entry.state.kind === "done" && entry.state.notice) {
        setNotices((previous) => new Map(previous).set(key, message));
      }
      onAnnounce?.(message);
    };
    put({ action, state: busyState(action), held: false });
    const now = nowOf(work, localNow);
    void write()
      .then(
        (answer) => answerState(action, answer, now),
        (error: unknown) => errorState(action, error),
      )
      .then((state) => {
        pending.current.delete(key);
        if (action === "answer" && state.kind === "done") {
          setDrafts((previous) => withoutKey(previous, key));
        }
        put({ action, state, held: true });
        clearTimeout(settled.current);
        settled.current = setTimeout(() => {
          setEntries(released);
          refresh();
        }, ANSWER_SHOWN_MS);
      });
  };
  return {
    canSnooze: list.snoozed !== null,
    notices,
    dismiss: (key) => setNotices((previous) => withoutKey(previous, key)),
    stateOf: (action, key) => {
      const entry = entries.get(key);
      return entry?.action === action ||
        (entry?.state.kind === "busy" && action !== "answer" && entry.action !== "answer")
        ? entry.state
        : null;
    },
    press: (action, item) => run(action, item, () => client[action](item.key)),
    confirmation: (item) => {
      const text = drafts.get(item.key) ?? "";
      return {
        text,
        change: (value) => setDrafts((previous) => new Map(previous).set(item.key, value)),
        send: (outcome) => run("answer", item, () => client.answer(item.key, outcome, text)),
      };
    },
  };
}

export function useWaitingRefresh(
  client: WaitingClient | null,
  work: Poll<WorkResponse>,
  pulls: Poll<PullsResponse>,
  onAnnounce?: (text: string) => void,
): WaitingRefresh | null {
  const [state, setState] = useState<ActionState | null>(null);
  const busy = useRef(false);
  const reset = useRef<ReturnType<typeof setTimeout>>(undefined);

  useEffect(() => () => clearTimeout(reset.current), []);

  if (client === null || !selectList(work.data)) return null;

  return {
    state,
    press: () => {
      if (busy.current) return;
      busy.current = true;
      clearTimeout(reset.current);
      setState(refreshBusyState());
      onAnnounce?.("Refreshing waiting list…");
      void client
        .refresh()
        .then(refreshAnswerState, refreshErrorState)
        .then((next) => {
          busy.current = false;
          work.refresh();
          pulls.refresh();
          onAnnounce?.(next.text);
          setState(next);
          clearTimeout(reset.current);
          reset.current = setTimeout(
            () => setState(null),
            next.kind === "done" ? REFRESH_DONE_MS : REFRESH_PROBLEM_MS,
          );
        });
    },
  };
}
