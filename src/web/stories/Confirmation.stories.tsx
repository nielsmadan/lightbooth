import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { ApiError } from "../api";
import type { WaitingEntry } from "../todo";
import { Card, Row, RowList } from "../ui";
import { ConfirmationPanel, WaitingAction } from "../WaitingAction";
import {
  type ActionState,
  answerState,
  busyState,
  errorState,
  type WaitingControls,
} from "../waitingControls";

const meta = { title: "Components/Confirmation" } satisfies Meta;
export default meta;
type Story = StoryObj<typeof meta>;

const item: WaitingEntry = {
  kind: "task",
  key: "EX-71",
  title: "Try the keyboard shortcut",
  url: null,
  owner: null,
  since: null,
  reason: null,
  needs: "confirm",
  askedBy: "alpha",
  detail: "Open the list.\nPress <Esc> to close it.",
  bot: null,
};

function Example({
  entry = item,
  state = null,
  enabled = true,
}: {
  entry?: WaitingEntry;
  state?: ActionState | null;
  enabled?: boolean;
}) {
  const [text, change] = useState(state && state.kind !== "done" ? "The list stays open." : "");
  const controls: WaitingControls | null = enabled
    ? {
        canSnooze: true,
        notices: new Map(),
        dismiss: () => {},
        confirmation: () => ({ text, change, send: () => {} }),
        stateOf: (action) => (action === "answer" ? state : null),
        press: () => {},
      }
    : null;
  return (
    <main className="ui-page" tabIndex={-1}>
      <Card title="To confirm" icon="check" domain="tasks" count={1}>
        <RowList>
          <Row
            icon="task"
            title={entry.title}
            tone="attention"
            meta={[entry.key]}
            open
            details={
              <ConfirmationPanel
                item={entry}
                instructions={entry.detail}
                controls={controls}
                notNow={
                  enabled ? (
                    <WaitingAction
                      action="snooze"
                      name={entry.title}
                      state={null}
                      onPress={() => {}}
                    />
                  ) : null
                }
              />
            }
          />
        </RowList>
      </Card>
    </main>
  );
}

export const Instructions: Story = { render: () => <Example /> };
export const WithoutInstructions: Story = {
  render: () => (
    <Example entry={{ ...item, title: "Check the export", detail: null, askedBy: null }} />
  ),
};
export const Busy: Story = { render: () => <Example state={busyState("answer")} /> };
export const Done: Story = {
  render: () => (
    <Example state={answerState("answer", { status: "answered", outcome: "confirm" }, 0)} />
  ),
};
export const Failed: Story = {
  render: () => (
    <Example
      state={errorState(
        "answer",
        new ApiError(502, "answer-command-failed", {
          status: "error",
          error: "answer-command-failed",
          id: "example-answer",
        }),
      )}
    />
  ),
};
export const NoRecipient: Story = {
  render: () => (
    <Example
      state={answerState(
        "answer",
        { status: "answered", outcome: "error", notification: "no-recipient" },
        0,
      )}
    />
  ),
};
export const ControlsOff: Story = { render: () => <Example enabled={false} /> };
