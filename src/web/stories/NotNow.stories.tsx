import type { Meta, StoryObj } from "@storybook/react-vite";
import type { ReactNode } from "react";
import { ApiError } from "../api";
import { listItems, SnoozedCard } from "../TodoView";
import type { SnoozedEntry } from "../todo";
import { Card, RowList } from "../ui";
import { WaitingAction } from "../WaitingAction";
import {
  type ActionState,
  answerState,
  busyState,
  errorState,
  type WaitingControls,
} from "../waitingControls";
import { time } from "./fixtures";

const meta = { title: "Components/Not now" } satisfies Meta;
export default meta;
type Story = StoryObj<typeof meta>;

const now = Date.parse(time);
const until = "2026-01-02T09:00:00Z";
const entry: SnoozedEntry = {
  kind: "task",
  key: "EX-31",
  title: "Example decision with a proposal",
  url: null,
  owner: "alpha",
  since: "2025-12-29T12:00:00Z",
  reason: "Example question: choose option one or option two",
  needs: "decision",
  askedBy: null,
  detail: null,
  bot: null,
  until,
};
const done = answerState("snooze", { status: "snoozed", until }, now);
const refused = answerState("snooze", { status: "refused", reason: "list-unavailable" }, now);

const showing = (state: ActionState | null): WaitingControls => ({
  announcement: "",
  canSnooze: true,
  notices: new Map(),
  dismiss: () => {},
  stateOf: () => state,
  confirmation: () => ({ text: "", change: () => {}, send: () => {} }),
  press: () => {},
});

function Page({ children }: { children: ReactNode }) {
  return (
    <main className="ui-page" tabIndex={-1}>
      {children}
    </main>
  );
}

const waiting = (state: ActionState) => (
  <Page>
    <Card title="Decisions" icon="hand" domain="tasks" count={1}>
      <RowList>
        {listItems([{ item: entry, group: "decisions", onHold: false }], now, showing(state))}
      </RowList>
    </Card>
  </Page>
);

export const Button: Story = {
  render: () => (
    <Page>
      <Card title="Not now and Undo" icon="snooze">
        {(
          [
            ["snooze", null],
            ["snooze", busyState("snooze")],
            ["snooze", done],
            ["unsnooze", null],
            ["unsnooze", busyState("unsnooze")],
          ] as const
        ).map(([action, state]) => (
          <div key={`${action} ${state?.kind}`}>
            <WaitingAction action={action} name={entry.title} state={state} onPress={() => {}} />
          </div>
        ))}
      </Card>
    </Page>
  ),
};

export const SnoozedGroup: Story = {
  render: () => (
    <Page>
      <SnoozedCard items={[entry]} now={now} controls={showing(null)} />
    </Page>
  ),
};

export const Refused: Story = { render: () => waiting(refused) };

export const Fault: Story = {
  render: () =>
    waiting(errorState("snooze", new ApiError(502, "Example snooze file is not writable"))),
};
