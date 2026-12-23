import type { Pull, PullsSnapshot } from "../shared/api";
import type { Client } from "./api";
import { Part } from "./Part";
import { Banner, Loading, nowOf, useReportFreshness } from "./shell";
import { ago, unixIso } from "./time";
import { usePoll } from "./usePoll";

const age = (at: number | null, now: number) =>
  at === null || !Number.isFinite(at) || Math.abs(at) > 8640000000000
    ? "unknown time"
    : ago(unixIso(at), now);
const forYou = (pull: Pull, maintainer: string | null) =>
  pull.waitingFor.kind === "maintainer" ||
  (pull.waitingFor.kind === "merge" && maintainer !== null && pull.waitingFor.who === maintainer);
const ranks = ["conflict", "checks", "reviewer", "author", "merge", "nobody", "nothing"];

function waiting(pull: Pull): string {
  const { kind, who } = pull.waitingFor;
  const person = who ?? "unknown";
  if (kind === "maintainer") return "Your review";
  if (kind === "reviewer") return `Review by ${person}`;
  if (kind === "checks") return `Checks ${pull.checks}`;
  if (kind === "conflict") return `Merge conflict · ${person}`;
  if (kind === "author") return `${person} to act`;
  if (kind === "merge") return `Ready to merge · ${person}`;
  if (kind === "nobody") return "Unowned";
  return kind;
}

function Title({ pull, repo }: { pull: Pull; repo: string }) {
  return pull.url.startsWith("https://github.com/") ? (
    <a
      href={pull.url}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={`${pull.title} · ${repo} #${pull.number}`}
    >
      {pull.title}
    </a>
  ) : (
    pull.title
  );
}

const reviewText = (text: string) => text.replaceAll("`", "").replace(/^\s*yes\s*[-–—]\s*/i, "");

function Reviewed({ pull, maintainer }: { pull: Pull; maintainer: string | null }) {
  return (
    <>
      {pull.answers.maintainer === true && pull.maintainerText !== null ? (
        <span className="pull-review">
          <strong>For {maintainer ?? "maintainer"}:</strong> {reviewText(pull.maintainerText)}
        </span>
      ) : null}
      {pull.answers.lookCloser === true && pull.lookCloserText !== null ? (
        <span className="pull-review">
          <strong>Look closer:</strong> {reviewText(pull.lookCloserText)}
        </span>
      ) : null}
    </>
  );
}

type Row = { repo: string; displayRepo: string; pull: Pull };
export function PullRow({
  row,
  now,
  maintainer,
  terminal = false,
}: {
  row: Row;
  now: number;
  maintainer: string | null;
  terminal?: boolean;
}) {
  const { pull, displayRepo } = row;
  const timestamp =
    pull.state === "merged"
      ? pull.mergedAt
      : pull.state === "closed"
        ? pull.closedAt
        : pull.updatedAt;
  const verb = pull.state === "merged" ? "merged" : pull.state === "closed" ? "closed" : "updated";
  if (terminal)
    return (
      <li className="pull-terminal">
        <Title pull={pull} repo={displayRepo} />{" "}
        <span className="muted">
          · {displayRepo} · #{pull.number} · {pull.agent ?? "none"} · {verb} {age(timestamp, now)}{" "}
          by {pull.state === "closed" ? (pull.closedBy ?? "unknown") : (pull.mergedBy ?? "unknown")}
          {pull.state === "closed" && pull.closingComment
            ? ` · ${pull.closingComment.slice(0, 300)}`
            : ""}
        </span>{" "}
        <Reviewed pull={pull} maintainer={maintainer} />
      </li>
    );
  return (
    <li className="pull-row">
      <div className="pull-heading">
        <strong className="pull-title">
          <Title pull={pull} repo={displayRepo} />
        </strong>
        <span className={`pull-badge${forYou(pull, maintainer) ? " pull-badge-you" : ""}`}>
          {waiting(pull)}
        </span>
      </div>
      <div className="pull-meta">
        {displayRepo} · #{pull.number} · {pull.agent ?? "none"}
        {pull.state === "draft"
          ? " · Draft"
          : pull.state !== "open"
            ? ` · State: ${pull.state}`
            : ""}
        {["passing", "failing", "running"].includes(pull.checks) ? ` · checks ${pull.checks}` : ""}
        {pull.conflict === true ? " · conflict" : ""} · {verb} {age(timestamp, now)}
      </div>
      <Reviewed pull={pull} maintainer={maintainer} />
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
  const unread =
    incomplete || snapshot.repos.some((repo) => repo.readAt === null || !repo.complete);
  const readTimes = snapshot.repos.flatMap((repo) => (repo.readAt === null ? [] : [repo.readAt]));
  const oldest = readTimes.length ? Math.min(...readTimes) : null;
  const names = snapshot.repos.map((repo) => repo.repo.split("/").at(-1) ?? repo.repo);
  const rows: Row[] = snapshot.repos.flatMap((repo, index) => {
    const name = names[index] ?? repo.repo;
    const unique = names.filter((other) => other.toLowerCase() === name.toLowerCase()).length === 1;
    return repo.pulls.map((pull) => ({
      repo: repo.repo,
      displayRepo: unique ? name : repo.repo,
      pull,
    }));
  });
  const active = rows.filter(({ pull }) => pull.state === "open" || pull.state === "draft");
  const yours = active
    .filter(({ pull }) => forYou(pull, snapshot.maintainer))
    .toSorted((a, b) => b.pull.updatedAt - a.pull.updatedAt);
  const others = active
    .filter(({ pull }) => !forYou(pull, snapshot.maintainer))
    .toSorted((a, b) => {
      const rank = (kind: string) => {
        const i = ranks.indexOf(kind);
        return i < 0 ? ranks.length : i;
      };
      return (
        rank(a.pull.waitingFor.kind) - rank(b.pull.waitingFor.kind) ||
        b.pull.updatedAt - a.pull.updatedAt
      );
    });
  const otherStates = rows
    .filter(({ pull }) => !["open", "draft", "closed", "merged"].includes(pull.state))
    .toSorted((a, b) => b.pull.updatedAt - a.pull.updatedAt);
  const empty = unread
    ? "No recorded pull requests; repository coverage may be incomplete."
    : "No pull requests.";
  const list = (items: Row[], terminal = false) =>
    items.length ? (
      <ul className="plain">
        {items.map((row) => (
          <PullRow
            key={`${row.repo}#${row.pull.number}`}
            row={row}
            now={now}
            maintainer={snapshot.maintainer}
            terminal={terminal}
          />
        ))}
      </ul>
    ) : (
      <p className="muted">{empty}</p>
    );
  return (
    <>
      <details
        className="pull-repos"
        open={unread || undefined}
        onToggle={(event) => {
          if (unread) event.currentTarget.open = true;
        }}
      >
        <summary aria-disabled={unread || undefined}>
          Repositories ({snapshot.repos.length})
          {unread ? " · incomplete" : oldest === null ? "" : ` · oldest read ${age(oldest, now)}`}
        </summary>
        <ul className="plain">
          {snapshot.repos.map((repo) => (
            <li key={repo.repo}>
              {repo.repo}: {repo.readAt === null || !repo.complete ? "unread · " : ""}
              {repo.readAt === null ? "never read" : age(repo.readAt, now)}
            </li>
          ))}
        </ul>
      </details>
      <section className="pull-group">
        <h3>Waiting for you ({yours.length})</h3>
        {list(yours)}
      </section>
      <section className="pull-group">
        <h3>Waiting on others ({others.length})</h3>
        {list(others)}
      </section>
      {otherStates.length ? (
        <section className="pull-group">
          <h3>Other ({otherStates.length})</h3>
          {list(otherStates)}
        </section>
      ) : null}
      {(["closed", "merged"] as const).map((state) => {
        const group = rows
          .filter(({ pull }) => pull.state === state)
          .toSorted(
            (a, b) =>
              ((state === "closed" ? b.pull.closedAt : b.pull.mergedAt) ?? 0) -
              ((state === "closed" ? a.pull.closedAt : a.pull.mergedAt) ?? 0),
          );
        return (
          <details className="pull-history" key={state}>
            <summary>
              {state === "closed" ? "Closed" : "Merged"} ({group.length})
            </summary>
            {list(group, true)}
          </details>
        );
      })}
    </>
  );
}

export function PullsView({ client, localNow }: { client: Client; localNow: number }) {
  const pulls = usePoll(client.pulls, 30_000);
  useReportFreshness(30_000, pulls);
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
