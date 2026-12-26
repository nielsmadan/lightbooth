import type { Meta, StoryObj } from "@storybook/react-vite";
import { type ReactNode, useState } from "react";
import {
  AppBar as Bar,
  StackedBars as Bars,
  Card as CardBox,
  CardGrid,
  Chip as ChipLabel,
  ChipList as Chips,
  Clamp as ClampText,
  CopyText as CopyTextValue,
  Disclosure as DisclosureBox,
  EmptyState as Empty,
  Facts as FactList,
  Freshness as Fresh,
  PageHeader as Header,
  ICON_NAMES,
  Icon as IconGlyph,
  Meter as MeterBar,
  Pill as PillLabel,
  type PlanTask,
  Plan as PlanView,
  Row as RowItem,
  RowList,
  Segmented as SegmentedControl,
  ShareBar as ShareBarView,
  ShareTrend as ShareTrendView,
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
        { id: "home", label: "Home", icon: "home" },
        { id: "todo", label: "Todo", icon: "todo", count: 3 },
        { id: "status", label: "Status", icon: "status" },
        { id: "prs", label: "PRs", icon: "pull" },
        { id: "fleet", label: "Fleet", icon: "fleet" },
        { id: "clock", label: "Clock", icon: "clock" },
        { id: "usage", label: "Usage", icon: "usage" },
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
        icon="status"
        domain="tasks"
        summary="7 owners, 2 of them waiting for you"
        stats={
          <>
            <StatValue icon="bell" value={4} label="Waiting for you" tone="attention" />
            <StatValue icon="pause" value={2} label="Blocked" tone="warn" />
            <StatValue
              icon="session"
              value={null}
              label="Running spores"
              unknownHint="Workers unreadable"
            />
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
          icon="bell"
          count={1}
          attention
          action={{ href: "#", label: "Open PRs" }}
        >
          <RowList>
            <RowItem
              icon="pull"
              tone="attention"
              title="Example pull request"
              pill={<PillLabel tone="attention">Your review</PillLabel>}
              age="5 min ago"
              meta={["example-repo", "#1"]}
            />
            <RowItem
              icon="pull"
              tone="ok"
              title="Example ready"
              pill={<PillLabel tone="ok">Passing</PillLabel>}
            />
          </RowList>
        </CardBox>
        <CardBox title="Health" icon="health" domain="fleet" span={6} footer="Read 12s ago">
          <Empty>All checks pass</Empty>
        </CardBox>
        <CardBox title="Tasks" icon="task" domain="tasks" count={null} span={6}>
          <Empty tick={false}>Tasks are not configured</Empty>
        </CardBox>
        {(["prs", "tasks", "fleet", "clock", "usage"] as const).map((domain) => (
          <CardBox key={domain} title={`Domain ${domain}`} icon="info" domain={domain} span={4}>
            <Empty tick={false}>The accent of this domain</Empty>
          </CardBox>
        ))}
      </CardGrid>
    </Page>
  ),
};

export const Stat: Story = {
  render: () => (
    <Page>
      <CardBox title="Numbers" icon="tokens">
        <StatGroup>
          <StatValue icon="bell" value={3} label="Waiting for you" tone="attention" />
          <StatValue icon="play" value={12} label="Working" tone="ok" />
          <StatValue icon="wait" value={1} label="Stale" tone="warn" />
          <StatValue icon="fail" value={2} label="Failing" tone="bad" />
          <StatValue icon="tokens" value="12,000" label="Tokens" />
          <StatValue value={null} label="Not read" />
        </StatGroup>
      </CardBox>
    </Page>
  ),
};

export const Pill: Story = {
  render: () => (
    <Page>
      <CardBox title="Tones" icon="info">
        <Chips>
          <PillLabel tone="attention" icon="review">
            Your review
          </PillLabel>
          <PillLabel tone="ok">Passing</PillLabel>
          <PillLabel tone="warn">Checks running</PillLabel>
          <PillLabel tone="bad">Failing</PillLabel>
          <PillLabel>Idle</PillLabel>
          <PillLabel tone="info">Draft</PillLabel>
        </Chips>
      </CardBox>
    </Page>
  ),
};

export const Chip: Story = {
  render: () => (
    <Page>
      <CardBox title="Chips" icon="info">
        <Chips>
          <ChipLabel icon="repo">example-repo</ChipLabel>
          <ChipLabel>#1</ChipLabel>
          <ChipLabel icon="check" tone="ok">
            checks passing
          </ChipLabel>
          <ChipLabel icon="wait" tone="warn">
            2 stale
          </ChipLabel>
          <ChipLabel icon="conflict" tone="bad">
            conflict
          </ChipLabel>
        </Chips>
      </CardBox>
    </Page>
  ),
};

export const Icon: Story = {
  render: () => (
    <Page>
      <CardBox title="Icons" icon="info">
        <Chips>
          {ICON_NAMES.map((name) => (
            <PillLabel key={name} icon={null}>
              <IconGlyph name={name} size={18} />
              {name}
            </PillLabel>
          ))}
        </Chips>
      </CardBox>
    </Page>
  ),
};

export const Clamp: Story = {
  render: () => (
    <Page>
      <CardBox title="Long text" icon="message">
        <ClampText>{"Example long reason that needs more than two lines. ".repeat(12)}</ClampText>
        <ClampText>Example short reason</ClampText>
      </CardBox>
    </Page>
  ),
};

export const Row: Story = {
  render: () => (
    <Page>
      <CardBox title="Rows" icon="todo" count={5}>
        <RowList>
          <RowItem
            icon="pull"
            tone="attention"
            title="Example linked pull request"
            href="https://github.com/example-org/example-repo/pull/1"
            pill={<PillLabel tone="attention">Your review</PillLabel>}
            age="5 min ago"
            meta={[
              <ChipLabel key="repo" icon="repo">
                <code className="ui-mono">example-repo</code>
              </ChipLabel>,
              "#1",
              "alpha",
              <ChipLabel key="checks" icon="check" tone="ok">
                checks passing
              </ChipLabel>,
            ]}
            extra={"Look closer: inspect example change. ".repeat(20)}
          />
          <RowItem
            icon="pull"
            tone="bad"
            title="A long example title that wraps onto a second line on a narrow screen without pushing the pill off the edge"
            pill={<PillLabel tone="bad">Merge conflict · example-agent</PillLabel>}
            age="2 h ago"
            meta={["example-repo", "#2"]}
          />
          <RowItem title="Title only" />
          <RowItem
            icon="task"
            title="With an action"
            age="3 h ago"
            action={
              <button type="button" className="ui-action">
                <IconGlyph name="snooze" size={14} />
                Example action
              </button>
            }
            meta={["EX-1", "alpha"]}
          />
          <RowItem
            icon="fleet"
            tone="ok"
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
      <CardBox title="Copyable text" icon="copy">
        <CopyTextValue text="proposals/example-decision.md" />
      </CardBox>
    </Page>
  ),
};

export const Disclosure: Story = {
  render: () => (
    <Page>
      <CardBox title="Disclosures" icon="info">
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
      <CardBox title="Waiting for you" icon="bell" count={0}>
        <Empty>Nothing waiting for you</Empty>
      </CardBox>
      <CardBox title="Unassigned" icon="unowned">
        <Empty tick={false}>Tasks are not configured</Empty>
        <Empty tick={false} icon="running">
          Loading…
        </Empty>
      </CardBox>
    </Page>
  ),
};

export const SourceError: Story = {
  render: () => (
    <Page>
      <CardBox title="Unread source" icon="sources">
        <SourceErrorBox
          source="Slime Mold"
          command="example-read --json"
          message={"example-read: exit 1\nExample source unavailable"}
        />
      </CardBox>
      <CardBox title="Partly read source" icon="sources">
        <SourceErrorBox
          heading="Some sources could not be read"
          command="example-read --json"
          message="Example search failed"
        />
      </CardBox>
      <CardBox title="Stale source" icon="sources">
        <SourceErrorBox
          source="Callboard"
          command="example-history"
          message="timed out"
          since={{ at: now - 300_000, now }}
        />
      </CardBox>
    </Page>
  ),
};

export const Facts: Story = {
  render: () => (
    <Page>
      <CardBox title="Facts in a subsection" icon="info">
        <Subsection title="Delivery" icon="message" count={2}>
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
      <CardBox title="Meters" icon="usage">
        <MeterBar fraction={0.45} label="Example quota used" tone="ok" />
        <MeterBar fraction={0.8} label="Example quota nearly used" tone="warn" />
        <MeterBar fraction={0.95} label="Example quota almost gone" tone="bad" />
      </CardBox>
    </Page>
  ),
};

function PeriodExample() {
  const [period, setPeriod] = useState(7);
  return (
    <SegmentedControl
      label="Example period"
      options={[
        { value: 1, label: "Last day" },
        { value: 7, label: "7 days" },
        { value: 30, label: "30 days" },
      ]}
      value={period}
      onChange={setPeriod}
    />
  );
}

export const Segmented: Story = {
  render: () => (
    <Page>
      <CardBox title="Period" icon="timer" domain="usage">
        <PeriodExample />
      </CardBox>
    </Page>
  ),
};

export const ShareBar: Story = {
  render: () => (
    <Page>
      <CardBox title="Share bar" icon="usage" domain="usage">
        <ShareBarView
          label="Spores 45%, Example-group 35%, Not attributed 20%"
          segments={[
            { id: "spore", label: "Spores (implementation)", value: 45, detail: "45%", series: 1 },
            { id: "example-group", label: "Example-group", value: 35, detail: "35%", series: 2 },
            { id: "none", label: "Not attributed", value: 20, detail: "20%", series: "muted" },
          ]}
        />
      </CardBox>
    </Page>
  ),
};

export const ShareTrend: Story = {
  render: () => (
    <Page>
      <CardBox title="Share trend" icon="usage" domain="usage">
        <ShareTrendView
          title="Implementation share by day (cost)"
          label="Implementation share per day"
          points={[
            {
              id: "1",
              label: "Dec 29",
              fraction: 0.42,
              readout: "Dec 29: 42% of spend",
              description: "Dec 29: 42% of spend",
            },
            {
              id: "2",
              label: "Dec 30",
              fraction: null,
              readout: "Dec 30: no report",
              description: "Dec 30: no report",
            },
            {
              id: "3",
              label: "Dec 31",
              fraction: 0.58,
              readout: "Dec 31: 58% of spend",
              description: "Dec 31: 58% of spend",
            },
          ]}
        />
      </CardBox>
    </Page>
  ),
};

const bar = (label: string, values: number[] | null) => ({
  id: label,
  label,
  values,
  readout: `${label}: ${values ? "example figures" : "no report"}`,
  description: label,
});
const exampleSeries = ["First", "Second", "Third", "Fourth"].map((label, index) => ({
  label,
  total: `${index + 1}K`,
}));

export const StackedBars: Story = {
  render: () => (
    <Page>
      <CardBox title="Several bars" icon="tokens">
        <Bars
          label="Example amounts"
          series={exampleSeries}
          bars={[bar("Dec 30", [6, 2, 1, 1]), bar("Dec 31", null), bar("Jan 1", [3, 1, 2, 1])]}
          peakLabel="10K"
        />
      </CardBox>
      <CardBox title="One bar" icon="tokens">
        <Bars
          label="Example amounts"
          series={exampleSeries}
          bars={[bar("Jan 1", [6, 2, 1, 1])]}
          peakLabel="10K"
        />
      </CardBox>
    </Page>
  ),
};

export const Freshness: Story = {
  render: () => (
    <Page>
      <CardBox title="Fresh" icon="timer">
        <Fresh receivedAt={now - 12_000} intervalMs={30_000} now={now} />
      </CardBox>
      <CardBox title="Late" icon="timer">
        <Fresh receivedAt={now - 300_000} intervalMs={30_000} now={now} />
      </CardBox>
    </Page>
  ),
};

const samplePlanTasks: PlanTask[] = [
  {
    key: "AL-1",
    title: "Ship parser extension",
    state: "doing",
    phase: "in_progress",
    step: 1,
    project: "alpha",
    waitsFor: null,
  },
  {
    key: "AL-2",
    title: "Add parallel step layout",
    state: "ready",
    phase: "ready",
    step: 2,
    project: "alpha",
    waitsFor: null,
  },
  {
    key: "AL-3",
    title: "Render prerequisite badges",
    state: "ready",
    phase: "ready",
    step: 2,
    project: "alpha",
    waitsFor: [{ key: "AL-1", title: "Ship parser extension", state: "doing" }],
  },
  {
    key: "AL-4",
    title: "Add Projects overview tab",
    state: "blocked",
    phase: "blocked",
    step: 3,
    project: "alpha",
    waitsFor: [
      { key: "AL-2", title: "Add parallel step layout", state: "ready" },
      { key: "AL-3", title: "Render prerequisite badges", state: "ready" },
    ],
  },
  {
    key: "AL-5",
    title: "Backfill older fixture notes",
    state: "inbox",
    phase: "ready",
    step: null,
    project: "alpha",
    waitsFor: null,
  },
];

const noPlanTasks: PlanTask[] = [
  {
    key: "BT-1",
    title: "Investigate timeout on retry",
    state: "ready",
    phase: "ready",
    step: null,
    project: "beta",
    waitsFor: null,
  },
  {
    key: "BT-2",
    title: "Clarify config migration path",
    state: "blocked",
    phase: "blocked",
    step: null,
    project: "beta",
    waitsFor: null,
  },
];

export const Plan: Story = {
  render: () => (
    <Page>
      <CardBox title="Plan with parallel steps and waits for" icon="todo" domain="tasks">
        <PlanView tasks={samplePlanTasks} available showProject />
      </CardBox>
      <CardBox title="Compact plan (Status row)" icon="todo" domain="tasks">
        <PlanView tasks={samplePlanTasks} available compact />
      </CardBox>
      <CardBox title="No plan" icon="todo" domain="tasks">
        <PlanView tasks={noPlanTasks} available />
      </CardBox>
      <CardBox title="Not available" icon="todo" domain="tasks">
        <PlanView tasks={[]} available={false} />
      </CardBox>
    </Page>
  ),
};
