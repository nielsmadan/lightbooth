import type { Meta, StoryObj } from "@storybook/react-vite";
import { Screen } from "./Screen";

const meta = {
  title: "Views/Projects",
  component: Screen,
  args: { view: "projects" },
} satisfies Meta<typeof Screen>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Populated: Story = { args: { state: "plans" } };
export const ProjectPage: Story = { args: { state: "plans", project: "alpha" } };
export const EmptyProject: Story = { args: { state: "plans", project: "delta" } };
export const ReposUnavailable: Story = { args: { state: "plans", project: "gamma" } };
export const NotAvailable: Story = { args: { state: "populated" } };
export const Loading: Story = { args: { state: "loading" } };
export const CommandUnavailable: Story = { args: { state: "error" } };
