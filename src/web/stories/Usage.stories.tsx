import type { Meta, StoryObj } from "@storybook/react-vite";
import { Screen } from "./Screen";

const meta = { title: "Views/Usage", component: Screen, args: { view: "usage" } } satisfies Meta<
  typeof Screen
>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Populated: Story = { args: { state: "populated" } };
export const PartialCost: Story = { args: { state: "populated", usage: "partial-cost" } };
export const GroupsMissing: Story = { args: { state: "populated", usage: "no-groups" } };
export const NoCost: Story = { args: { state: "populated", usage: "no-cost" } };
export const Loading: Story = { args: { state: "loading" } };
export const SourceError: Story = { args: { state: "error" } };
export const PartialCoverage: Story = { args: { state: "populated", usage: "partial" } };
export const OneDay: Story = { args: { state: "populated", usage: "one-day" } };
export const NoFigures: Story = { args: { state: "populated", usage: "no-figures" } };
export const ThirtyDays: Story = { args: { state: "populated", usage: "month" } };
export const MissedDay: Story = { args: { state: "populated", usage: "gap" } };
export const Stale: Story = { args: { state: "populated", usage: "stale" } };
export const Missing: Story = { args: { state: "populated", usage: "missing" } };
export const Paused: Story = { args: { state: "populated", usage: "paused" } };
export const Unconfigured: Story = { args: { state: "populated", usage: "unconfigured" } };
export const Unreadable: Story = { args: { state: "populated", usage: "unreadable" } };
export const Off: Story = { args: { state: "populated", usage: "off" } };
export const LimitsStale: Story = { args: { state: "populated", limits: "stale" } };
export const LimitsExpired: Story = { args: { state: "populated", limits: "expired" } };
export const LimitsUnknown: Story = { args: { state: "populated", limits: "unknown" } };
export const LimitsNoData: Story = { args: { state: "populated", limits: "no-data" } };
export const LimitsSourceError: Story = { args: { state: "populated", limits: "source-error" } };
export const LimitsOff: Story = { args: { state: "populated", limits: "off" } };
export const PaceStates: Story = { args: { state: "populated", pace: "edge" } };
export const PaceWorkFailed: Story = { args: { state: "populated", pace: "source-error" } };
export const Phone: Story = {
  args: { state: "populated" },
  parameters: {
    viewport: {
      options: { phone: { name: "Phone 390", styles: { width: "390px", height: "844px" } } },
    },
  },
  globals: { viewport: { value: "phone" } },
};
