import type { WorkSnapshot } from "../shared/api";
import type { Client } from "./api";
import { Part } from "./Part";
import { PullRow } from "./Pulls";
import { Banner, Loading, nowOf } from "./shell";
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
          {task.forMaintainer ? " · Waiting for Niels" : ""}
          {task.stale && threshold !== null ? ` · no update for ${threshold} days` : ""}
        </li>
      ))}
    </ul>
  );
}
function Counts({ counts }: { counts: Owner["counts"] }) {
  return (
    <span>
      {count(counts.inProgress)} in progress · {count(counts.blocked)} blocked ·{" "}
      {count(counts.forMaintainer)} waiting for Niels · {count(counts.pulls)} open PRs ·{" "}
      {count(counts.workers)} running spores
      {counts.stale !== null && counts.stale > 0 ? ` · ${counts.stale} stale` : ""}
    </span>
  );
}
function OwnerLine({
  owner,
  now,
  threshold,
}: {
  owner: Owner;
  now: number;
  threshold: number | null;
}) {
  const session = owner.session;
  return (
    <details className="status-owner">
      <summary>
        <strong>{owner.name}</strong>
        {owner.counts.forMaintainer !== null && owner.counts.forMaintainer > 0
          ? " · Waiting for Niels"
          : ""}{" "}
        · {session ? `${session.state} · ${age(session.since, now)}` : "session unknown"}
        <br />
        <Counts counts={owner.counts} />
      </summary>
      {session?.title ? <p>{session.title}</p> : null}
      <h4>Tasks</h4>
      <Tasks tasks={owner.tasks} now={now} threshold={threshold} />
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
            {pull.stale !== null ? `Stale: ${pull.stale ? "yes" : "no"}` : ""}
            {pull.parked ? ` · Parked: ${pull.parked.reason}` : ""}
          </li>
        ))}
      </ul>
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
  return (
    <>
      <p>
        Waiting for Niels: <strong>{total === null ? "unknown" : total}</strong>
      </p>
      <p>
        {Object.entries(work.sources)
          .map(
            ([name, source]) =>
              `${name}: ${source.status === "ok" ? age(source.readAt, now) : source.status === "unconfigured" ? "not configured" : source.status}`,
          )
          .join(" · ")}
      </p>
      {groups.map((group) => (
        <section key={group.label}>
          <h3>{group.label}</h3>
          {work.owners
            .filter(group.test)
            .toSorted(
              (a, b) =>
                Number((b.counts.forMaintainer ?? 0) > 0) -
                Number((a.counts.forMaintainer ?? 0) > 0),
            )
            .map((owner) => (
              <OwnerLine key={owner.name} owner={owner} now={now} threshold={work.staleAfterDays} />
            ))}
        </section>
      ))}
      <details className="status-owner">
        <summary>
          <strong>Unassigned</strong> · {count(work.unowned.count)} tasks
          <br />
          <Counts counts={work.unowned.counts} />
        </summary>
        {work.unowned.count !== null && work.unowned.count > work.unowned.tasks.length ? (
          <p>
            showing {work.unowned.tasks.length} of {work.unowned.count}
          </p>
        ) : null}
        <Tasks tasks={work.unowned.tasks} now={now} threshold={work.staleAfterDays} />
      </details>
    </>
  );
}
export function StatusView({ client, localNow }: { client: Client; localNow: number }) {
  const work = usePoll(client.work, 30_000, 45_000);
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
