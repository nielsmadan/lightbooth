import type { Meta, StoryObj } from "@storybook/react-vite";
import { Screen } from "./Screen";

const meta = { title: "Views/Home", component: Screen, args: { view: "home" } } satisfies Meta<
  typeof Screen
>;
export default meta;
type Story = StoryObj<typeof meta>;
export const Populated: Story = { args: { state: "todo" } };
export const UntitledSession: Story = { args: { state: "roster" } };
export const AllClear: Story = { args: { state: "todo-empty" } };
export const SourcesFailing: Story = { args: { state: "error" } };
export const PartlyRead: Story = { args: { state: "partial" } };
export const FirstLoad: Story = { args: { state: "loading" } };
export const UsageOff: Story = { args: { state: "populated", usage: "off" } };
export const LimitsStale: Story = { args: { state: "todo", limits: "stale" } };
export const LimitsExpired: Story = { args: { state: "todo", limits: "expired" } };
export const LimitsUnknown: Story = { args: { state: "todo", limits: "unknown" } };
export const LimitsNoData: Story = { args: { state: "todo", limits: "no-data" } };
export const LimitsOff: Story = { args: { state: "todo", limits: "off" } };
export const PaceStates: Story = { args: { state: "todo", pace: "edge" } };
export const PaceWorkFailed: Story = { args: { state: "todo", pace: "source-error" } };
export const LongContent: Story = { args: { state: "long" } };
export const SingleList: Story = { args: { state: "todo-list" } };
export const SingleListPartial: Story = { args: { state: "todo-list-partial" } };
export const Phone: Story = {
  args: { state: "todo" },
  parameters: {
    viewport: {
      options: { phone: { name: "Phone 390", styles: { width: "390px", height: "844px" } } },
    },
  },
  globals: { viewport: { value: "phone" } },
};
