import type { Meta, StoryObj } from "@storybook/react-vite";
import { Screen } from "./Screen";

const meta = { title: "Views/Status", component: Screen, args: { view: "status" } } satisfies Meta<
  typeof Screen
>;
export default meta;
type Story = StoryObj<typeof meta>;
export const Populated: Story = { args: { state: "populated" } };
export const WithPlans: Story = { args: { state: "plans" } };
export const NamedGroups: Story = { args: { state: "roster" } };
export const EmptyOwner: Story = { args: { state: "empty" } };
export const Loading: Story = { args: { state: "loading" } };
export const CommandUnavailable: Story = { args: { state: "error" } };
export const SourcesUnavailable: Story = { args: { state: "partial" } };
export const LongContent: Story = { args: { state: "long" } };

export const SnoozedTask: Story = { args: { state: "todo-list-snooze" } };
export const TasksUnconfigured: Story = { args: { state: "unconfigured" } };
