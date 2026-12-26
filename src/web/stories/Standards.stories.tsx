import type { Meta, StoryObj } from "@storybook/react-vite";
import { Screen } from "./Screen";

const meta = {
  title: "Views/Standards",
  component: Screen,
  args: { view: "standards", state: "populated" },
} satisfies Meta<typeof Screen>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Populated: Story = { args: { standards: "populated" } };
export const FilteredByKind: Story = {
  args: { standards: "populated", standardsKinds: ["python"] },
};
export const OldResults: Story = { args: { standards: "old" } };
export const WithProblems: Story = { args: { standards: "problems" } };
export const NeverRun: Story = { args: { standards: "never-run" } };
export const NoConfiguration: Story = { args: { standards: "unconfigured" } };
export const SourceError: Story = { args: { standards: "source-error" } };
export const Off: Story = { args: { standards: "off" } };
export const Phone: Story = {
  args: { standards: "populated" },
  parameters: {
    viewport: {
      options: { phone: { name: "Phone 390", styles: { width: "390px", height: "844px" } } },
    },
  },
  globals: { viewport: { value: "phone" } },
};
