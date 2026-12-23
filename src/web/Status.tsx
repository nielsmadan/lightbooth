import type { WorkSnapshot } from "../shared/api";
import type { Client } from "./api";
import { Part } from "./Part";
import { PullRow } from "./Pulls";
import { Banner, Loading, nowOf, useReportFreshness } from "./shell";
import { ago, unixIso } from "./time";
import { usePoll } from "./usePoll";

const age = (at: number | null, now: number) =>
  at === null || !Number.isFinite(at) || Math.abs(at) > 8640000000000
    ? "unknown"
    : ago(unixIso(at), now);
const count = (value: number | null) => (value === null ? "–" : value);
type Owner = WorkSnapshot["owners"][number];
type Task = Owner["tasks"][number];
export const totalWaiting = (work: WorkSnapshot): number | null => {
  const counts = [
    ...work.owners.map((owner) => owner.counts.forMaintainer),
    ...(work.sources.tasks?.status === "unconfigured" ? [] : [work.unowned.counts.forMaintainer]),
  ];
  return counts.some((value) => value === null)
    ? null
    : counts.reduce<number>((sum, value) => sum + (value ?? 0), 0);
};
function Tasks({
  tasks,
  now,
  threshold,
}: {
  tasks: Task[];
  now: number;
  threshold: number | null;
}) {
  return (
    <ul>
      {tasks.map((task, index) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: task display keys are not unique
        <li key={index}>
          <strong>{task.key}</strong> · {task.title} · {task.state ?? "unknown"} · updated{" "}
          {age(task.updatedAt, now)}
          {task.holdReason ? ` · ${task.holdReason}` : ""}
          {task.forMaintainer ? (
            <>
              {" "}
              · <span className="pull-badge pull-badge-you">Waiting for you</span>
            </>
          ) : null}
          {task.stale && threshold !== null ? ` · no update for ${threshold} days` : ""}
        </li>
      ))}
    </ul>
  );
}
const plural = (value: number | null, singular: string, multiple: string) =>
  `${count(value)} ${value === 1 ? singular : multiple}`;
function Counts({ counts, taskStatus }: { counts: Owner["counts"]; taskStatus: string }) {
  const taskCounts =
    taskStatus === "unconfigured"
      ? "tasks not configured"
      : taskStatus === "unreadable"
        ? "tasks unreadable"
        : `${count(counts.inProgress)} in progress · ${count(counts.blocked)} blocked`;
  return (
    <span>
      {taskCounts} · {count(counts.forMaintainer)} waiting for you ·{" "}
      {plural(counts.pulls, "open PR", "open PRs")} ·{" "}
      {plural(counts.workers, "running spore", "running spores")}
      {counts.stale !== null && counts.stale > 0 ? ` · ${counts.stale} stale` : ""}
    </span>
  );
}
function OwnerLine({
  owner,
  now,
  threshold,
  taskStatus,
}: {
  owner: Owner;
  now: number;
  threshold: number | null;
  taskStatus: string;
}) {
  const session = owner.session;
  return (
    <details className="status-owner">
      <summary>
        <strong>{owner.name}</strong>
        {owner.counts.forMaintainer !== null && owner.counts.forMaintainer > 0 ? (
          <>
            {" "}
            · <span className="pull-badge pull-badge-you">Waiting for you</span>
          </>
        ) : null}{" "}
        · {session ? `${session.state} · ${age(session.since, now)}` : "session unknown"}
        <br />
        <Counts counts={owner.counts} taskStatus={taskStatus} />
      </summary>
      {session?.title ? <p>{session.title}</p> : null}
      {owner.tasks.length ? (
        <>
          <h4>Tasks</h4>
          <Tasks tasks={owner.tasks} now={now} threshold={threshold} />
        </>
      ) : null}
      {owner.pulls.length ? (
        <>
          <h4>Pull requests</h4>
          <ul className="plain">
            {owner.pulls.map((pull) => (
              <li key={`${pull.repo}-${pull.number}`}>
                <ul className="plain">
                  <PullRow
                    row={{ repo: pull.repo, displayRepo: pull.repo, pull }}
                    now={now}
                    maintainer={null}
                  />
                </ul>
                {pull.stale === true ? <span className="pull-badge">Stale</span> : null}
                {pull.parked ? ` · Parked: ${pull.parked.reason}` : ""}
              </li>
            ))}
          </ul>
        </>
      ) : null}
      {owner.workers.length ? (
        <>
          <h4>Running spores</h4>
          <ul>
            {owner.workers.map((worker, index) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: worker rows have no unique identifier
              <li key={index}>
                {worker.project} · {worker.task} · {worker.profile} · {worker.state} ·{" "}
                {age(worker.since, now)}
              </li>
            ))}
          </ul>
        </>
      ) : null}
      {owner.tasks.length + owner.pulls.length + owner.workers.length === 0 ? (
        <p>
          {taskStatus !== "ok" ||
          owner.counts.pulls !== 0 ||
          owner.counts.workers !== 0 ||
          owner.counts.inProgress !== 0 ||
          owner.counts.blocked !== 0 ||
          owner.counts.forMaintainer !== 0 ||
          (owner.counts.stale ?? 0) > 0
            ? "Some work is unavailable"
            : "Nothing open"}
        </p>
      ) : null}
    </details>
  );
}
export function Status({ work, now }: { work: WorkSnapshot; now: number }) {
  const groups = [
    { label: "Stewards", test: (owner: Owner) => owner.group === "stewards" },
    { label: "Leads", test: (owner: Owner) => owner.group === "leads" },
    {
      label: "Other",
      test: (owner: Owner) => owner.group !== "stewards" && owner.group !== "leads",
    },
  ];
  const total = totalWaiting(work);
  const taskStatus = work.sources.tasks?.status ?? "unreadable";
  return (
    <>
      <div className="status-total">
        <strong>{total === null ? "unknown" : total}</strong> <span>waiting for you</span>
        {taskStatus === "unconfigured" ? (
          <span> · from pull requests only, tasks not configured</span>
        ) : null}
      </div>
      <p>
        Sources:{" "}
        {Object.entries(work.sources)
          .map(
            ([name, source]) =>
              `${name}: ${source.status === "ok" ? age(source.readAt, now) : source.status === "unconfigured" ? "not configured" : source.status}`,
          )
          .join(" · ")}
      </p>
      {groups.map((group) => {
        const owners = work.owners
          .filter(group.test)
          .toSorted(
            (a, b) =>
              Number((b.counts.forMaintainer ?? 0) > 0) - Number((a.counts.forMaintainer ?? 0) > 0),
          );
        return owners.length ? (
          <section key={group.label}>
            <h3>{group.label}</h3>
            {owners.map((owner) => (
              <OwnerLine
                key={owner.name}
                owner={owner}
                now={now}
                threshold={work.staleAfterDays}
                taskStatus={taskStatus}
              />
            ))}
          </section>
        ) : null;
      })}
      <section>
        <h3>Unassigned</h3>
        {taskStatus !== "ok" || work.unowned.count === 0 ? (
          <p>
            {taskStatus === "unconfigured"
              ? "tasks not configured"
              : taskStatus === "unreadable"
                ? "tasks unreadable"
                : taskStatus === "ok"
                  ? "0 tasks"
                  : `tasks ${taskStatus}`}
          </p>
        ) : (
          <details className="status-owner">
            <summary>
              {plural(work.unowned.count, "task", "tasks")}
              <br />
              <Counts counts={work.unowned.counts} taskStatus={taskStatus} />
            </summary>
            {work.unowned.count !== null && work.unowned.count > work.unowned.tasks.length ? (
              <p>
                showing {work.unowned.tasks.length} of {work.unowned.count}
              </p>
            ) : null}
            {work.unowned.tasks.length ? (
              <Tasks tasks={work.unowned.tasks} now={now} threshold={work.staleAfterDays} />
            ) : null}
          </details>
        )}
      </section>
    </>
  );
}
export function StatusView({ client, localNow }: { client: Client; localNow: number }) {
  const work = usePoll(client.work, 30_000, 45_000);
  useReportFreshness(30_000, work);
  return (
    <>
      <Banner errors={[work]} localNow={localNow} />
      <main>
        {work.data ? (
          <section>
            <h2>Status</h2>
            {!work.data.work.ok ? <p>Status unavailable</p> : null}
            <Part part={work.data.work} now={nowOf(work, localNow)}>
              {(data) => <Status work={data} now={nowOf(work, localNow)} />}
            </Part>
          </section>
        ) : (
          <Loading name="Status" area="status" />
        )}
      </main>
    </>
  );
}
