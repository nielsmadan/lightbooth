import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { WaitingActionName, WaitingAnswer, WorkResponse } from "../shared/api";
import { ApiError, describeError, type WaitingClient } from "./api";
import { nowOf } from "./shell";
import { fullTime, futureText, instantMs } from "./time";
import { selectList, type WaitingEntry, type WaitingList } from "./todo";
import type { Poll } from "./usePoll";

// Long enough to read the answer before the refreshed list moves the row.
export const ANSWER_SHOWN_MS = 1200;

export type ActionState =
  | { kind: "busy"; text: string }
  | { kind: "done"; text: string; title?: string }
  | { kind: "problem"; text: string; detail: string | null };

type Entry = { action: WaitingActionName; state: ActionState; held: boolean };
type Entries = ReadonlyMap<string, Entry>;

export interface WaitingControls {
  stateOf(action: WaitingActionName, key: string): ActionState | null;
  press(action: WaitingActionName, item: Pick<WaitingEntry, "key" | "title">): void;
  announcement: string;
}

const WORDS = {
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
} as const satisfies Record<WaitingActionName, object>;

const UNAVAILABLE = "The list can't be read right now. Try again later.";
const REFUSALS: Partial<Record<string, string>> = {
  "until-past": "The return time has already passed. Try again.",
  "until-too-far": "The return time is too far away.",
  "list-unavailable": UNAVAILABLE,
};

const problem = (text: string, detail: string | null = null): ActionState => ({
  kind: "problem",
  text,
  detail,
});

export const busyState = (action: WaitingActionName): ActionState => ({
  kind: "busy",
  text: WORDS[action].busy,
});

export function answerState(
  action: WaitingActionName,
  answer: WaitingAnswer,
  now: number,
): ActionState {
  switch (answer.status) {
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
      const known = REFUSALS[answer.reason];
      return known ? problem(known) : problem("Slime Mold refused this.", answer.reason);
    }
  }
}

export function errorState(action: WaitingActionName, error: unknown): ActionState {
  switch (error instanceof ApiError ? error.status : null) {
    case 403:
    case 404:
      return problem("This page is out of date. Reload it and try again.", describeError(error));
    case 409:
      return problem(UNAVAILABLE);
    case 410:
      return problem(WORDS[action].gone);
    default:
      return problem(WORDS[action].failed, describeError(error));
  }
}

const released = (entries: Entries): Entries =>
  new Map([...entries].map(([key, entry]) => [key, { ...entry, held: false }]));

function stillShown(entries: Entries, list: WaitingList): Entries {
  const keys = {
    snooze: new Set(list.items.map(({ item }) => item.key)),
    unsnooze: new Set(list.snoozed?.map(({ key }) => key)),
  };
  const kept = [...entries].filter(
    ([key, { action, state, held }]) =>
      state.kind === "busy" || held || (state.kind === "problem" && keys[action].has(key)),
  );
  return kept.length === entries.size ? entries : new Map(kept);
}

export function useWaitingControls(
  client: WaitingClient | null,
  work: Poll<WorkResponse>,
  localNow: number,
): WaitingControls | null {
  const [entries, setEntries] = useState<Entries>(new Map());
  const [announcement, setAnnouncement] = useState("");
  const settled = useRef<ReturnType<typeof setTimeout>>(undefined);
  const { data, refresh } = work;

  useEffect(() => () => clearTimeout(settled.current), []);

  useLayoutEffect(() => {
    const list = selectList(data);
    if (list) setEntries((previous) => stillShown(previous, list));
  }, [data]);

  if (client === null || !selectList(data)?.snoozed) return null;

  return {
    announcement,
    stateOf: (action, key) => {
      const entry = entries.get(key);
      return entry?.action === action || entry?.state.kind === "busy" ? entry.state : null;
    },
    press: (action, { key, title }) => {
      const current = entries.get(key);
      if (current?.state.kind === "busy") return;
      if (current?.action === action && current.state.kind === "done") return;
      const put = (entry: Entry) => {
        setEntries((previous) => new Map(previous).set(key, entry));
        setAnnouncement(`${title}: ${entry.state.text}`);
      };
      put({ action, state: busyState(action), held: false });
      const now = nowOf(work, localNow);
      void client[action](key)
        .then(
          (answer) => answerState(action, answer, now),
          (error: unknown) => errorState(action, error),
        )
        .then((state) => {
          put({ action, state, held: true });
          clearTimeout(settled.current);
          settled.current = setTimeout(() => {
            setEntries(released);
            refresh();
          }, ANSWER_SHOWN_MS);
        });
    },
  };
}
