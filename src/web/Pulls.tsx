import type { Pull, PullsSnapshot } from "../shared/api";
import type { Client } from "./api";
import { Part } from "./Part";
import { Banner, Loading, nowOf } from "./shell";
import { ago, clockTime, unixIso } from "./time";
import { usePoll } from "./usePoll";

const STATES = ["open", "draft", "closed", "merged"] as const;
const age = (at: number | null, now: number) =>
  at === null ? "never read" : ago(unixIso(at), now);

function waiting(pull: Pull, maintainer: string): string {
  const { kind, who } = pull.waitingFor;
  if (kind === "maintainer") return `maintainer review: ${maintainer}`;
  if (kind === "reviewer") return `review: ${who ?? "unknown"}`;
  if (kind === "checks") return "checks";
  if (kind === "conflict") return "conflict";
  if (kind === "author") return `author${who ? `: ${who}` : ""}`;
  if (kind === "nobody") return "nobody (unowned)";
  if (kind === "nothing") return "nothing";
  return kind;
}

function PullRow({ pull, repo, maintainer }: { pull: Pull; repo: string; maintainer: string }) {
  const safe = pull.url.startsWith("https://github.com/");
  const label = `#${pull.number} ${pull.title}`;
  const active = pull.state !== "closed" && pull.state !== "merged";
  return (
    <li className="card">
      <header>
        <strong>
          {repo}{" "}
          {safe ? (
            <a href={pull.url} target="_blank" rel="noopener noreferrer">
              {label}
            </a>
          ) : (
            label
          )}
        </strong>
      </header>
      {!STATES.includes(pull.state as (typeof STATES)[number]) ? <p>State: {pull.state}</p> : null}
      <p>
        Owner: {pull.agent ?? "none"} · checks: {pull.checks}
        {active
          ? ` · conflict: ${pull.conflict === null ? "unknown" : pull.conflict ? "yes" : "no"}`
          : ""}
      </p>
      {pull.maintainerText !== null ? <p>{pull.maintainerText.slice(0, 200)}</p> : null}
      {pull.lookCloserText !== null ? <p>{pull.lookCloserText.slice(0, 200)}</p> : null}
      {active ? (
        <p>Waiting for: {waiting(pull, maintainer)}</p>
      ) : pull.state === "closed" ? (
        <p>
          Closed by {pull.closedBy ?? "unknown"}
          {pull.closingComment ? `: ${pull.closingComment.slice(0, 300)}` : ""}
        </p>
      ) : (
        <p>
          Merged by {pull.mergedBy ?? "unknown"}{" "}
          {pull.mergedAt === null ? "at an unknown time" : clockTime(unixIso(pull.mergedAt))}
        </p>
      )}
    </li>
  );
}

function Pulls({
  snapshot,
  now,
  incomplete,
}: {
  snapshot: PullsSnapshot;
  now: number;
  incomplete: boolean;
}) {
  const rows = snapshot.repos.flatMap((repo) =>
    repo.pulls.map((pull) => ({ repo: repo.repo, pull })),
  );
  const unread =
    incomplete || snapshot.repos.some((repo) => repo.readAt === null || !repo.complete);
  const states: readonly string[] = rows.some(
    (row) => !STATES.includes(row.pull.state as (typeof STATES)[number]),
  )
    ? [...STATES, "other"]
    : STATES;
  return (
    <>
      <h3>Repositories</h3>
      <ul className="plain">
        {snapshot.repos.map((repo) => (
          <li key={repo.repo}>
            {repo.repo}: {repo.readAt === null || !repo.complete ? "unread · " : ""}
            {age(repo.readAt, now)}
          </li>
        ))}
      </ul>
      {states.map((state) => {
        const group = rows
          .filter((row) =>
            state === "other"
              ? !STATES.includes(row.pull.state as (typeof STATES)[number])
              : row.pull.state === state,
          )
          .toSorted((a, b) => {
            const time = (p: Pull) =>
              state === "closed"
                ? (p.closedAt ?? 0)
                : state === "merged"
                  ? (p.mergedAt ?? 0)
                  : p.updatedAt;
            return time(b.pull) - time(a.pull);
          });
        return (
          <section key={state}>
            <h3>{state.charAt(0).toUpperCase() + state.slice(1)}</h3>
            {group.length === 0 ? (
              <p className="muted">
                {unread
                  ? "No recorded pull requests; repository coverage may be incomplete."
                  : "No pull requests."}
              </p>
            ) : (
              <ul className="plain">
                {group.map(({ repo, pull }) => (
                  <PullRow
                    key={`${repo}#${pull.number}`}
                    repo={repo}
                    pull={pull}
                    maintainer={snapshot.maintainer}
                  />
                ))}
              </ul>
            )}
          </section>
        );
      })}
    </>
  );
}

export function PullsView({ client, localNow }: { client: Client; localNow: number }) {
  const pulls = usePoll(client.pulls, 30_000);
  return (
    <>
      <Banner errors={[pulls]} localNow={localNow} />
      <main>
        {pulls.data ? (
          <section>
            <h2>Pull requests</h2>
            <Part part={pulls.data.pulls} now={nowOf(pulls, localNow)}>
              {(snapshot) => (
                <Pulls
                  snapshot={snapshot}
                  now={nowOf(pulls, localNow)}
                  incomplete={pulls.data?.pulls.warnings.length !== 0}
                />
              )}
            </Part>
          </section>
        ) : (
          <Loading name="Pull requests" area="pulls" />
        )}
      </main>
    </>
  );
}
