import type { Meta, StoryObj } from "@storybook/react-vite";
import { Screen } from "./Screen";

const meta = { title: "Views/Usage", component: Screen, args: { view: "usage" } } satisfies Meta<
  typeof Screen
>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Populated: Story = { args: { state: "populated" } };
export const Loading: Story = { args: { state: "loading" } };
export const SourceError: Story = { args: { state: "error" } };
export const Paused: Story = { args: { state: "paused" } };
