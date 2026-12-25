import type { Pull, PullsSnapshot } from "../shared/api";
import type { Client } from "./api";
import { Part } from "./Part";
import { plural, type RailTone } from "./pills";
import {
  forYou,
  hasUnreadRepos,
  isActive,
  type Row as PullEntry,
  pullRows,
  reviewText,
  safePullUrl,
} from "./pullRows";
import { Banner, Loading, nowOf, useReportFreshness } from "./shell";
import { unixMs } from "./time";
import { knownText, tallyText } from "./todo";
import {
  Card,
  CardGrid,
  Chip,
  Clamp,
  Disclosure,
  EmptyState,
  type IconName,
  PageHeader,
  Pill,
  Row,
  RowList,
  Stat,
} from "./ui";
import { usePoll } from "./usePoll";
import { When } from "./When";

const age = (at: number | null, now: number, before?: string) => (
  <When before={before} at={unixMs(at)} now={now} />
);
const ranks = ["conflict", "checks", "reviewer", "author", "merge", "nobody", "nothing"];

const personText = (who: string | null, maintainer: string | null, missing: string) =>
  who === null ? missing : who === maintainer ? "you" : who;

function waiting(pull: Pull, maintainer: string | null): string {
  const { kind, who } = pull.waitingFor;
  const person = personText(who, maintainer, "unknown");
  if (kind === "maintainer") return "Your review";
  if (kind === "reviewer") return `Review by ${person}`;
  if (kind === "checks") return `Checks ${pull.checks}`;
  if (kind === "conflict") return `Merge conflict · ${person}`;
  if (kind === "author") return `${person === "you" ? "You" : person} to act`;
  if (kind === "merge") return `Ready to merge · ${person}`;
  if (kind === "nobody") return "Unowned";
  return kind;
}

const WAITING_TONES: Partial<Record<string, RailTone>> = { conflict: "bad", merge: "ok" };
const CHECK_TONES: Partial<Record<string, RailTone>> = {
  passing: "ok",
  failing: "bad",
  running: "warn",
};
const CHECK_ICONS: Partial<Record<string, IconName>> = {
  passing: "check",
  failing: "x",
  running: "running",
};
const WAITING_ICONS: Partial<Record<string, IconName>> = {
  maintainer: "review",
  reviewer: "review",
  conflict: "conflict",
  author: "user",
  merge: "merge",
  nobody: "unowned",
};
const STATE_ICONS: Partial<Record<string, IconName>> = {
  draft: "draft",
  closed: "closed",
  merged: "merge",
};

const waitingTone = (pull: Pull, maintainer: string | null): RailTone | undefined => {
  const { kind } = pull.waitingFor;
  if (forYou(pull, maintainer)) return "attention";
  return kind === "checks" ? CHECK_TONES[pull.checks] : WAITING_TONES[kind];
};

function WaitingPill({ pull, maintainer }: { pull: Pull; maintainer: string | null }) {
  const { kind } = pull.waitingFor;
  return (
    <Pill
      tone={waitingTone(pull, maintainer)}
      icon={kind === "checks" ? CHECK_ICONS[pull.checks] : WAITING_ICONS[kind]}
    >
      {waiting(pull, maintainer)}
    </Pill>
  );
}

export const checksChip = (checks: string) => (
  <Chip key="checks" icon={CHECK_ICONS[checks]} tone={CHECK_TONES[checks]}>
    checks {checks}
  </Chip>
);

function Reviewed({ pull }: { pull: Pull }) {
  const notes = [
    pull.answers.maintainer === true
      ? (["For you:", pull.maintainerText, "attention"] as const)
      : null,
    pull.answers.lookCloser === true
      ? (["Look closer:", pull.lookCloserText, "warn"] as const)
      : null,
  ];
  return notes.map((note) =>
    note?.[1] ? (
      <div key={note[0]} className="ui-note" data-tone={note[2]}>
        <Clamp>
          <strong>{note[0]}</strong> {reviewText(note[1])}
        </Clamp>
      </div>
    ) : null,
  );
}

const STATE_LABELS: Partial<Record<string, string>> = { draft: "Draft", open: "" };

export function PullRow({
  row,
  now,
  maintainer,
  notes = [],
}: {
  row: PullEntry;
  now: number;
  maintainer: string | null;
  notes?: string[];
}) {
  const { pull, displayRepo } = row;
  const { state } = pull;
  const closed = state === "merged" || state === "closed";
  const verb = closed ? state : "updated";
  const at =
    state === "merged" ? pull.mergedAt : state === "closed" ? pull.closedAt : pull.updatedAt;
  const by = state === "merged" ? pull.mergedBy : pull.closedBy;
  return (
    <Row
      icon={STATE_ICONS[state] ?? "pull"}
      tone={closed ? undefined : waitingTone(pull, maintainer)}
      title={pull.title}
      href={safePullUrl(pull)}
      linkLabel={`${pull.title} · ${displayRepo} #${pull.number}`}
      pill={closed ? null : <WaitingPill pull={pull} maintainer={maintainer} />}
      age={age(at, now, `${verb} `)}
      meta={[
        <Chip key="repo" icon="repo">
          <code className="ui-mono">{displayRepo}</code>
        </Chip>,
        `#${pull.number}`,
        <Chip key="agent" icon="user">
          {pull.agent ?? "no agent"}
        </Chip>,
        closed
          ? `${verb} by ${personText(by, maintainer, "—")}`
          : (STATE_LABELS[state] ?? `State: ${state}`),
        pull.waitingFor.kind !== "checks" && ["passing", "failing", "running"].includes(pull.checks)
          ? checksChip(pull.checks)
          : null,
        pull.conflict === true && pull.waitingFor.kind !== "conflict" ? (
          <Chip key="conflict" icon="conflict" tone="bad">
            conflict
          </Chip>
        ) : null,
        ...notes,
      ]}
      extra={
        <>
          {state === "closed" && pull.closingComment ? (
            <Clamp>{pull.closingComment.slice(0, 300)}</Clamp>
          ) : null}
          <Reviewed pull={pull} />
        </>
      }
    />
  );
}

function Pulls({
  snapshot,
  now,
  warnings,
}: {
  snapshot: PullsSnapshot;
  now: number;
  warnings: string[];
}) {
  const unread = hasUnreadRepos(snapshot, warnings);
  const readTimes = snapshot.repos.flatMap((repo) => (repo.readAt === null ? [] : [repo.readAt]));
  const oldest = readTimes.length ? Math.min(...readTimes) : null;
  const rows = pullRows(snapshot);
  const active = rows.filter(isActive);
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
  const list = (
    items: PullEntry[],
    { none = <EmptyState tick={false}>{empty}</EmptyState>, columns = false } = {},
  ) =>
    items.length ? (
      <RowList columns={columns}>
        {items.map((row) => (
          <PullRow
            key={`${row.repo}#${row.pull.number}`}
            row={row}
            now={now}
            maintainer={snapshot.maintainer}
          />
        ))}
      </RowList>
    ) : (
      none
    );
  const closed = rows
    .filter(({ pull }) => pull.state === "closed")
    .toSorted((a, b) => (b.pull.closedAt ?? 0) - (a.pull.closedAt ?? 0));
  const merged = rows
    .filter(({ pull }) => pull.state === "merged")
    .toSorted((a, b) => (b.pull.mergedAt ?? 0) - (a.pull.mergedAt ?? 0));
  const known = (items: PullEntry[]) => knownText({ count: items.length, complete: !unread });
  const failing = active.filter(({ pull }) => pull.checks === "failing");
  const conflicts = active.filter(({ pull }) => pull.conflict === true);
  const repoCount = plural(snapshot.repos.length, "repository", "repositories");
  return (
    <>
      <PageHeader
        title="Pull requests"
        icon="pull"
        domain="prs"
        summary={`${tallyText({ count: active.length, complete: !unread })} open across ${repoCount}${unread ? ", coverage is incomplete" : ""}`}
        stats={
          <>
            <Stat
              icon="bell"
              value={known(yours)}
              label="Waiting for you"
              tone={yours.length ? "attention" : undefined}
            />
            <Stat icon="wait" value={known(others)} label="Waiting on others" />
            <Stat
              icon="fail"
              value={known(failing)}
              label="Failing checks"
              tone={failing.length ? "bad" : undefined}
            />
            <Stat
              icon="conflict"
              value={known(conflicts)}
              label="Merge conflicts"
              tone={conflicts.length ? "bad" : undefined}
            />
          </>
        }
      />
      <Card
        title="Waiting for you"
        icon="bell"
        domain="prs"
        count={known(yours)}
        attention={yours.length > 0}
      >
        {list(yours, {
          columns: true,
          none: unread ? undefined : <EmptyState>Nothing waiting for you.</EmptyState>,
        })}
      </Card>
      <Card title="Waiting on others" icon="wait" domain="prs" count={known(others)}>
        {list(others, { columns: true })}
      </Card>
      {otherStates.length ? (
        <Card title="Other" icon="unknown" domain="prs" count={known(otherStates)}>
          {list(otherStates, { columns: true })}
        </Card>
      ) : null}
      <CardGrid>
        <Card title="History" icon="history" domain="prs" span={7}>
          <Disclosure summary={`Closed (${closed.length})`}>{list(closed)}</Disclosure>
          <Disclosure summary={`Merged (${merged.length})`}>{list(merged)}</Disclosure>
        </Card>
        <Card title="Coverage" icon="sources" domain="prs" span={5}>
          <Disclosure
            locked={unread}
            summary={
              unread ? (
                <span className="ui-warn-text">{`Repositories (${snapshot.repos.length}) · incomplete`}</span>
              ) : (
                <>
                  {`Repositories (${snapshot.repos.length})`}
                  {oldest === null ? null : age(oldest, now, " · oldest read ")}
                </>
              )
            }
          >
            <RowList>
              {snapshot.repos.map((repo) => (
                <Row
                  key={repo.repo}
                  icon="repo"
                  tone={repo.readAt === null || !repo.complete ? "warn" : undefined}
                  title={<code className="ui-mono">{repo.repo}</code>}
                  pill={
                    repo.readAt === null || !repo.complete ? <Pill tone="warn">Unread</Pill> : null
                  }
                  age={repo.readAt === null ? "never read" : age(repo.readAt, now)}
                />
              ))}
            </RowList>
          </Disclosure>
        </Card>
      </CardGrid>
    </>
  );
}

export function PullsView({ client, localNow }: { client: Client; localNow: number }) {
  const pulls = usePoll(client.pulls, 30_000);
  useReportFreshness(30_000, pulls);
  return (
    <>
      <Banner errors={[pulls]} localNow={localNow} />
      {pulls.data?.pulls.ok ? (
        <Part part={pulls.data.pulls} now={nowOf(pulls, localNow)}>
          {(snapshot) => (
            <Pulls
              snapshot={snapshot}
              now={nowOf(pulls, localNow)}
              warnings={pulls.data?.pulls.warnings ?? []}
            />
          )}
        </Part>
      ) : (
        <>
          <PageHeader
            title="Pull requests"
            icon="pull"
            domain="prs"
            summary="Open work across the repositories"
          />
          {pulls.data ? (
            <Card title="Open pull requests" icon="pull" domain="prs">
              <Part part={pulls.data.pulls} now={nowOf(pulls, localNow)}>
                {() => null}
              </Part>
            </Card>
          ) : (
            <Loading name="Open pull requests" icon="pull" domain="prs" />
          )}
        </>
      )}
    </>
  );
}
