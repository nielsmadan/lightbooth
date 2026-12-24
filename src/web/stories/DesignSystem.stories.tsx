import type { Meta, StoryObj } from "@storybook/react-vite";
import { type ReactNode, useState } from "react";
import {
  AppBar as Bar,
  Card as CardBox,
  CardGrid,
  CopyText as CopyTextValue,
  Disclosure as DisclosureBox,
  EmptyState as Empty,
  Facts as FactList,
  Freshness as Fresh,
  PageHeader as Header,
  Meter as MeterBar,
  Pill as PillLabel,
  Row as RowItem,
  RowList,
  SourceError as SourceErrorBox,
  StatGroup,
  Stat as StatValue,
  Subsection,
} from "../ui";
import type { Theme } from "../ui/theme";

const meta = { title: "Design system" } satisfies Meta;
export default meta;
type Story = StoryObj<typeof meta>;

const now = Date.parse("2026-01-01T12:00:00Z");

function Page({ children }: { children: ReactNode }) {
  return <main className="ui-page">{children}</main>;
}

function BarExample() {
  const [theme, setTheme] = useState<Theme>("system");
  return (
    <Bar
      tabs={[
        { id: "home", label: "Home" },
        { id: "todo", label: "Todo", count: 3 },
        { id: "status", label: "Status" },
        { id: "prs", label: "PRs" },
        { id: "fleet", label: "Fleet" },
        { id: "clock", label: "Clock" },
        { id: "usage", label: "Usage" },
      ]}
      current="status"
      freshness={<Fresh receivedAt={now - 12_000} intervalMs={30_000} now={now} />}
      theme={theme}
      onTheme={setTheme}
    />
  );
}

export const AppBar: Story = { render: () => <BarExample /> };

export const PageHeader: Story = {
  render: () => (
    <Page>
      <Header
        title="Status"
        summary="7 owners, 2 of them waiting for you"
        stats={
          <>
            <StatValue value={4} label="Waiting for you" tone="attention" />
            <StatValue value={2} label="Blocked" />
            <StatValue value={null} label="Running spores" unknownHint="Workers unreadable" />
          </>
        }
      />
    </Page>
  ),
};

export const Card: Story = {
  render: () => (
    <Page>
      <CardGrid>
        <CardBox
          title="Waiting for you"
          count={1}
          attention
          action={{ href: "#", label: "Open PRs" }}
        >
          <RowList>
            <RowItem
              title="Example pull request"
              pill={<PillLabel tone="attention">Your review</PillLabel>}
              age="5 min ago"
              meta={["example-repo", "#1"]}
            />
            <RowItem title="Example ready" pill={<PillLabel tone="ok">Passing</PillLabel>} />
          </RowList>
        </CardBox>
        <CardBox title="Health" span={6} footer="Read 12s ago">
          <Empty>All checks pass</Empty>
        </CardBox>
        <CardBox title="Tasks" count={null} span={6}>
          <Empty tick={false}>Tasks are not configured</Empty>
        </CardBox>
      </CardGrid>
    </Page>
  ),
};

export const Stat: Story = {
  render: () => (
    <Page>
      <CardBox title="Numbers">
        <StatGroup>
          <StatValue value={3} label="Waiting for you" tone="attention" />
          <StatValue value={12} label="Working" tone="ok" />
          <StatValue value={1} label="Stale" tone="warn" />
          <StatValue value={2} label="Failing" tone="bad" />
          <StatValue value="12,000" label="Tokens" />
          <StatValue value={null} label="Not read" />
        </StatGroup>
      </CardBox>
    </Page>
  ),
};

export const Pill: Story = {
  render: () => (
    <Page>
      <CardBox title="Tones">
        <StatGroup>
          <PillLabel tone="attention">Your review</PillLabel>
          <PillLabel tone="ok">Passing</PillLabel>
          <PillLabel tone="warn">Checks running</PillLabel>
          <PillLabel tone="bad">Failing</PillLabel>
          <PillLabel>Idle</PillLabel>
          <PillLabel tone="info">Draft</PillLabel>
        </StatGroup>
      </CardBox>
    </Page>
  ),
};

export const Row: Story = {
  render: () => (
    <Page>
      <CardBox title="Rows" count={4}>
        <RowList>
          <RowItem
            title="Example linked pull request"
            href="https://github.com/example-org/example-repo/pull/1"
            pill={<PillLabel tone="attention">Your review</PillLabel>}
            age="5 min ago"
            meta={[
              <code key="repo" className="ui-mono">
                example-repo
              </code>,
              "#1",
              "alpha",
              "checks passing",
            ]}
            extra="Look closer: inspect example change"
          />
          <RowItem
            title="A long example title that wraps onto a second line on a narrow screen without pushing the pill off the edge"
            pill={<PillLabel tone="bad">Merge conflict · example-agent</PillLabel>}
            age="2 h ago"
            meta={["example-repo", "#2"]}
          />
          <RowItem title="Title only" />
          <RowItem
            title="Expandable"
            pill={<PillLabel tone="ok">Working</PillLabel>}
            age="1 min ago"
            meta={["2 tasks", "1 open PR"]}
            details={
              <>
                <span>Details sit on the nested surface.</span>
                <RowList>
                  <RowItem title="Nested row" age="2 min ago" meta={["alpha"]} />
                </RowList>
              </>
            }
          />
        </RowList>
      </CardBox>
    </Page>
  ),
};

export const CopyText: Story = {
  render: () => (
    <Page>
      <CardBox title="Copyable text">
        <CopyTextValue text="proposals/example-decision.md" />
      </CardBox>
    </Page>
  ),
};

export const Disclosure: Story = {
  render: () => (
    <Page>
      <CardBox title="Disclosures">
        <DisclosureBox summary="Closed (12)">Folded content</DisclosureBox>
        <DisclosureBox summary="Open from the start" open>
          Visible content
        </DisclosureBox>
        <DisclosureBox summary="Locked open" locked>
          This cannot be folded while its data is incomplete.
        </DisclosureBox>
      </CardBox>
    </Page>
  ),
};

export const EmptyState: Story = {
  render: () => (
    <Page>
      <CardBox title="Waiting for you" count={0}>
        <Empty>Nothing waiting for you</Empty>
      </CardBox>
      <CardBox title="Unassigned">
        <Empty tick={false}>Tasks are not configured</Empty>
      </CardBox>
    </Page>
  ),
};

export const SourceError: Story = {
  render: () => (
    <Page>
      <CardBox title="Unread source">
        <SourceErrorBox
          source="Slime Mold"
          command="example-read --json"
          message={"example-read: exit 1\nExample source unavailable"}
        />
      </CardBox>
      <CardBox title="Partly read source">
        <SourceErrorBox
          heading="Some sources could not be read"
          command="example-read --json"
          message="Example search failed"
        />
      </CardBox>
      <CardBox title="Stale source">
        <SourceErrorBox
          source="Callboard"
          command="example-history"
          message="timed out"
          since="5 min ago"
        />
      </CardBox>
    </Page>
  ),
};

export const Facts: Story = {
  render: () => (
    <Page>
      <CardBox title="Facts in a subsection">
        <Subsection title="Delivery" count={2}>
          <FactList
            items={[
              ["Binding", "live"],
              ["Launchd exit", null],
            ]}
          />
        </Subsection>
      </CardBox>
    </Page>
  ),
};

export const Meter: Story = {
  render: () => (
    <Page>
      <CardBox title="Meters">
        <MeterBar fraction={0.45} label="Example quota used" tone="ok" />
        <MeterBar fraction={0.8} label="Example quota nearly used" tone="warn" />
        <MeterBar fraction={0.95} label="Example quota almost gone" tone="bad" />
      </CardBox>
    </Page>
  ),
};

export const Freshness: Story = {
  render: () => (
    <Page>
      <CardBox title="Fresh">
        <Fresh receivedAt={now - 12_000} intervalMs={30_000} now={now} />
      </CardBox>
      <CardBox title="Late">
        <Fresh receivedAt={now - 300_000} intervalMs={30_000} now={now} />
      </CardBox>
    </Page>
  ),
};
