import type { Meta, StoryObj } from "@storybook/react-vite";
import { Screen } from "./Screen";

const meta = {
  title: "Views/Models",
  component: Screen,
  args: { view: "models", state: "populated" },
} satisfies Meta<typeof Screen>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Populated: Story = { args: { models: "populated" } };
export const OldValues: Story = { args: { models: "old" } };
export const NoKey: Story = { args: { models: "no-key" } };
export const NothingFetched: Story = { args: { models: "unread" } };
export const UnknownStatus: Story = { args: { models: "unknown-status" } };
export const NoProfiles: Story = { args: { models: "no-profiles" } };
export const SourceError: Story = { args: { models: "source-error" } };
export const Off: Story = { args: { models: "off" } };
export const Loading: Story = { args: { state: "loading" } };
export const Phone: Story = {
  args: { models: "populated" },
  parameters: {
    viewport: {
      options: { phone: { name: "Phone 390", styles: { width: "390px", height: "844px" } } },
    },
  },
  globals: { viewport: { value: "phone" } },
};
