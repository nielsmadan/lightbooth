import type { Meta, StoryObj } from "@storybook/react-vite";
import { Screen } from "./Screen";

const meta = { title: "Views/Fleet", component: Screen, args: { view: "fleet" } } satisfies Meta<
  typeof Screen
>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Populated: Story = { args: { state: "populated" } };
export const Empty: Story = { args: { state: "empty" } };
export const Loading: Story = { args: { state: "loading" } };
export const SourceError: Story = { args: { state: "error" } };
export const Partial: Story = { args: { state: "partial" } };
export const LongContent: Story = { args: { state: "long" } };
