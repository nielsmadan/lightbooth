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
export const TokenUsage: Story = { args: { state: "tokens" } };
export const Paused: Story = { args: { state: "paused" } };
export const LimitsStale: Story = { args: { state: "populated", limits: "stale" } };
export const LimitsExpired: Story = { args: { state: "populated", limits: "expired" } };
export const LimitsUnknown: Story = { args: { state: "populated", limits: "unknown" } };
export const LimitsNoData: Story = { args: { state: "populated", limits: "no-data" } };
export const LimitsSourceError: Story = { args: { state: "populated", limits: "source-error" } };
export const LimitsOff: Story = { args: { state: "populated", limits: "off" } };
