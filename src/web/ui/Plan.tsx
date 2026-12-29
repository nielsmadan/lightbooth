import { Chip, ChipList, pullStateChip } from "./Chip";
import { Clamp } from "./Clamp";
import { Disclosure } from "./Disclosure";
import { EmptyState } from "./EmptyState";
import { Icon, type IconName } from "./Icon";
import { Pill } from "./Pill";
import type { Tone } from "./tone";

export interface PlanPrereq {
  key: string;
  title: string;
  state: string | null;
}

export interface PlanTask {
  key: string;
  title: string;
  state: string | null;
  phase: string;
  step?: number | null;
  project?: string | null;
  waitsFor?: PlanPrereq[] | null;
  pullState?: string | null;
  forMaintainer?: boolean;
  snoozed?: boolean;
}

export interface PlanStepGroup {
  step: number;
  tasks: PlanTask[];
}

export interface PlanGroups {
  now: PlanTask[];
  next: PlanStepGroup | null;
  later: PlanStepGroup[];
  notPlanned: PlanTask[];
  noPlan: boolean;
}

export function groupPlan(tasks: readonly PlanTask[]): PlanGroups {
  const now = tasks
    .filter((task) => task.phase === "in_progress")
    .toSorted((a, b) => (a.step ?? Infinity) - (b.step ?? Infinity));
  const rest = tasks.filter((task) => task.phase !== "in_progress");
  const byStep = new Map<number, PlanTask[]>();
  const notPlanned: PlanTask[] = [];
  for (const task of rest) {
    if (typeof task.step === "number") {
      const bucket = byStep.get(task.step);
      if (bucket) bucket.push(task);
      else byStep.set(task.step, [task]);
    } else {
      notPlanned.push(task);
    }
  }
  const steps: PlanStepGroup[] = [...byStep.entries()]
    .toSorted(([a], [b]) => a - b)
    .map(([step, groupTasks]) => ({ step, tasks: groupTasks }));
  const [next = null, ...later] = steps;
  const noPlan = tasks.length > 0 && tasks.every((task) => typeof task.step !== "number");
  return { now, next, later, notPlanned, noPlan };
}

export function hasPlanData(work: {
  projects?: unknown[] | null;
  owners: readonly { tasks: readonly { step?: number | null; waitsFor?: unknown }[] }[];
  unowned: { tasks: readonly { step?: number | null; waitsFor?: unknown }[] };
}): boolean {
  if (work.projects !== null && work.projects !== undefined) return true;
  const allTasks = [...work.owners.flatMap((owner) => owner.tasks), ...work.unowned.tasks];
  return allTasks.some((task) => task.step !== undefined || task.waitsFor !== undefined);
}

const formatState = (state: string | null): string =>
  state ? state.slice(0, 1).toUpperCase() + state.slice(1).replaceAll("_", " ") : "State unknown";

const taskRail = (task: PlanTask): Exclude<Tone, "neutral"> | undefined => {
  const held = task.phase === "blocked";
  if (task.forMaintainer && !held && !task.snoozed) return "attention";
  if (task.phase === "in_progress") return "info";
  if (held || task.state === "blocked") return "warn";
  return undefined;
};

function TaskStatePill({ task }: { task: PlanTask }) {
  const held = task.phase === "blocked";
  if (task.forMaintainer && !held && !task.snoozed) {
    return <Pill tone="attention">Waiting for you</Pill>;
  }
  if (task.snoozed) {
    return <Pill icon="snooze">Snoozed</Pill>;
  }
  if (task.forMaintainer && held) {
    return (
      <Pill tone="warn" icon="pause">
        On hold
      </Pill>
    );
  }
  if (task.phase === "in_progress") {
    return (
      <Pill tone="info" icon="play">
        {formatState(task.state)}
      </Pill>
    );
  }
  return (
    <Pill tone={held || task.state === "blocked" ? "warn" : "neutral"} icon={null}>
      {formatState(task.state)}
    </Pill>
  );
}

function PlanCard({ task, showProject }: { task: PlanTask; showProject: boolean }) {
  const prereqs = task.waitsFor ?? [];
  return (
    <li className="ui-plan-item" data-rail={taskRail(task)}>
      <div className="ui-plan-item-head">
        <div className="ui-plan-item-title">
          <Clamp lines={2}>{task.title}</Clamp>
        </div>
        <TaskStatePill task={task} />
      </div>
      <div className="ui-plan-item-meta">
        <Chip>
          <code className="ui-mono">{task.key}</code>
        </Chip>
        {showProject && task.project ? <Chip icon="repo">{task.project}</Chip> : null}
        {typeof task.step === "number" && task.phase === "in_progress" ? (
          <Chip>step {task.step}</Chip>
        ) : null}
        {pullStateChip(task.pullState)}
      </div>
      {prereqs.length > 0 ? (
        <div className="ui-plan-waits">
          <span className="ui-plan-waits-label">
            <Icon name="wait" size={12} />
            Waits for
          </span>
          <ul className="ui-plan-waits-list">
            {prereqs.map((dep) => (
              <li key={dep.key} className="ui-plan-waits-item">
                <code className="ui-mono">{dep.key}</code>
                <span className="ui-plan-waits-title">{dep.title}</span>
                <span className="ui-plan-waits-state">{dep.state ?? "unknown"}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </li>
  );
}

function PlanBand({
  label,
  icon,
  step,
  tasks,
  showProject,
}: {
  label: string;
  icon: IconName;
  step?: number;
  tasks: readonly PlanTask[];
  showProject: boolean;
}) {
  const parallel = tasks.length > 1;
  return (
    <section
      className="ui-plan-band"
      aria-label={step !== undefined ? `${label} (step ${step})` : label}
    >
      <div className="ui-plan-band-head">
        <span className="ui-plan-band-label">
          <Icon name={icon} size={14} />
          {label}
        </span>
        {step !== undefined ? <Chip>step {step}</Chip> : null}
        {parallel ? <Chip tone="info">{tasks.length} in parallel</Chip> : null}
      </div>
      <ul className="ui-plan-grid" data-parallel={parallel || undefined}>
        {tasks.map((task, index) => (
          <PlanCard
            // biome-ignore lint/suspicious/noArrayIndexKey: task keys may repeat across projects
            key={`${task.key}-${index}`}
            task={task}
            showProject={showProject}
          />
        ))}
      </ul>
    </section>
  );
}

function CompactBand({ label, tasks }: { label: string; tasks: readonly PlanTask[] }) {
  const parallel = tasks.length > 1;
  return (
    <div className="ui-plan-compact-band">
      <span className="ui-plan-compact-label">{label}</span>
      <ul className="ui-plan-compact-grid" data-parallel={parallel || undefined}>
        {tasks.map((task, index) => (
          <li
            // biome-ignore lint/suspicious/noArrayIndexKey: task keys may repeat across projects
            key={`${task.key}-${index}`}
            className="ui-plan-compact-item"
            data-rail={taskRail(task)}
          >
            <code className="ui-mono ui-plan-compact-key">{task.key}</code>
            <span className="ui-plan-compact-title">{task.title}</span>
            {task.waitsFor && task.waitsFor.length > 0 ? (
              <span className="ui-plan-compact-waits">waits for {task.waitsFor.length}</span>
            ) : null}
          </li>
        ))}
      </ul>
    </div>
  );
}

export interface PlanProps {
  tasks: readonly PlanTask[];
  available: boolean;
  compact?: boolean;
  showProject?: boolean;
  emptyText?: string;
}

export function Plan({
  tasks,
  available,
  compact = false,
  showProject = false,
  emptyText = "No open tasks",
}: PlanProps) {
  if (!available) {
    if (compact) {
      return <span className="ui-plan-note">Plans are not available yet</span>;
    }
    return <EmptyState tick={false}>Plans are not available yet</EmptyState>;
  }

  if (tasks.length === 0) {
    if (compact) return null;
    return <EmptyState>{emptyText}</EmptyState>;
  }

  const { now, next, later, notPlanned, noPlan } = groupPlan(tasks);

  if (compact) {
    const laterCount = later.reduce((sum, group) => sum + group.tasks.length, 0);
    return (
      <div className="ui-plan-compact">
        {noPlan ? (
          <div className="ui-plan-no-plan">
            <Pill tone="warn" icon="alert">
              No plan
            </Pill>
            <span className="ui-plan-note">Open tasks have no step</span>
          </div>
        ) : null}
        {now.length > 0 ? <CompactBand label="Now" tasks={now} /> : null}
        {next ? <CompactBand label="Next" tasks={next.tasks} /> : null}
        {laterCount > 0 || notPlanned.length > 0 ? (
          <div className="ui-plan-compact-more">
            {laterCount > 0 ? <span>+{laterCount} later</span> : null}
            {notPlanned.length > 0 ? <span>+{notPlanned.length} not planned</span> : null}
          </div>
        ) : null}
      </div>
    );
  }

  return (
    <div className="ui-plan">
      {noPlan ? (
        <div className="ui-plan-no-plan">
          <Pill tone="warn" icon="alert">
            No plan
          </Pill>
          <span className="ui-plan-note">Open tasks have no step assigned</span>
        </div>
      ) : null}
      {now.length > 0 ? (
        <PlanBand label="Now" icon="play" tasks={now} showProject={showProject} />
      ) : null}
      {next ? (
        <PlanBand
          label="Next"
          icon="next"
          step={next.step}
          tasks={next.tasks}
          showProject={showProject}
        />
      ) : null}
      {later.map((group) => (
        <PlanBand
          key={group.step}
          label="Later"
          icon="history"
          step={group.step}
          tasks={group.tasks}
          showProject={showProject}
        />
      ))}
      {notPlanned.length > 0 ? (
        <Disclosure
          summary={
            <ChipList>
              <span>Not planned</span>
              <Chip>{notPlanned.length}</Chip>
            </ChipList>
          }
        >
          <ul className="ui-plan-grid">
            {notPlanned.map((task, index) => (
              <PlanCard
                // biome-ignore lint/suspicious/noArrayIndexKey: task keys may repeat across projects
                key={`${task.key}-${index}`}
                task={task}
                showProject={showProject}
              />
            ))}
          </ul>
        </Disclosure>
      ) : null}
    </div>
  );
}
