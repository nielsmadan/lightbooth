import type { Meta, StoryObj } from "@storybook/react-vite";
import { ApiError } from "../api";
import { PageHeader, Stat } from "../ui";
import { ActionProblem, RefreshAction } from "../WaitingAction";
import {
  type ActionState,
  refreshAnswerState,
  refreshBusyState,
  refreshErrorState,
} from "../waitingControls";

const meta = { title: "Components/Refresh" } satisfies Meta;
export default meta;
type Story = StoryObj<typeof meta>;

const show = (state: ActionState | null) => (
  <main className="ui-page" tabIndex={-1}>
    <PageHeader
      title="Todo"
      icon="todo"
      domain="tasks"
      summary="7 things wait for you, 1 on hold."
      action={<RefreshAction state={state} onPress={() => {}} />}
      stats={
        <>
          <Stat value="7" label="Waiting for you" icon="bell" tone="attention" />
          <Stat value="2" label="Pull requests" icon="pull" domain="prs" />
          <Stat value="4" label="Tasks" icon="task" domain="tasks" />
          <Stat value="1" label="Blocked on you" icon="wait" domain="clock" />
        </>
      }
    />
    <ActionProblem state={state} />
  </main>
);

export const Idle: Story = { render: () => show(null) };

export const Working: Story = { render: () => show(refreshBusyState()) };

export const Refreshed: Story = {
  render: () =>
    show(
      refreshAnswerState({
        status: "refreshed",
        refreshedAt: "2026-01-01T12:00:00Z",
        complete: true,
        problems: [],
      }),
    ),
};

export const Incomplete: Story = {
  render: () =>
    show(
      refreshAnswerState({
        status: "refreshed",
        refreshedAt: "2026-01-01T12:00:00Z",
        complete: false,
        problems: ["Example search failed: review requests"],
      }),
    ),
};

export const Pending: Story = {
  render: () => show(refreshAnswerState({ status: "pending", reason: "still-running" })),
};

export const Failed: Story = {
  render: () => show(refreshErrorState(new ApiError(502, "Example refresh command failed"))),
};
