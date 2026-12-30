import type { Meta, StoryObj } from "@storybook/react-vite";
import { Screen } from "./Screen";

const meta = { title: "Views/Todo", component: Screen, args: { view: "todo" } } satisfies Meta<
  typeof Screen
>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Populated: Story = { args: { state: "todo" } };
export const Empty: Story = { args: { state: "todo-empty" } };
export const PullRequestsOnly: Story = { args: { state: "todo-pulls" } };
export const TasksOnly: Story = { args: { state: "todo-tasks" } };
export const TasksUnconfigured: Story = { args: { state: "unconfigured" } };
export const TasksUnreadable: Story = { args: { state: "todo-unread" } };
export const SourceError: Story = { args: { state: "error" } };
export const Partial: Story = { args: { state: "partial" } };
export const LongContent: Story = { args: { state: "long" } };
export const Loading: Story = { args: { state: "loading" } };
export const SingleList: Story = { args: { state: "todo-list" } };
export const SingleListPartial: Story = { args: { state: "todo-list-partial" } };
export const SingleListEmpty: Story = { args: { state: "todo-list-empty" } };
export const NoMarks: Story = { args: { state: "todo-list-no-marks" } };
export const ParkedOnly: Story = { args: { state: "todo-list-parked" } };
export const UnknownMark: Story = { args: { state: "todo-list-unknown" } };
export const ToConfirm: Story = { args: { state: "todo-list-confirm" } };
export const Snoozed: Story = { args: { state: "todo-list-snooze" } };
export const SnoozeNotOffered: Story = { args: { state: "todo-list" } };
export const BotUpdates: Story = { args: { state: "todo-list-bots" } };
export const PullStates: Story = { args: { state: "todo-list-pull-states" } };
export const Pushes: Story = { args: { state: "todo-list-pushes" } };
export const PushesPhone: Story = {
  args: { state: "todo-list-pushes" },
  parameters: {
    viewport: {
      options: { phone: { name: "Phone 390", styles: { width: "390px", height: "844px" } } },
    },
  },
  globals: { viewport: { value: "phone" } },
};
