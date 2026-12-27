import type { ReactNode } from "react";
import type {
  AccountLimits,
  LimitsResponse,
  Open,
  PaceLevel,
  SubscriptionPace,
  WorkResponse,
} from "../shared/api";
import { type LimitRow, usedTone, windowState, worstFirst } from "./limitRows";
import { Part } from "./Part";
import { futureText, unixMs } from "./time";
import { EmptyState, Meter, Pill, Row, RowList, Subsection, type Tone, Unknown } from "./ui";
import { When } from "./When";

function WindowRow({ title, row, now }: { title: string; row: LimitRow; now: number }) {
  const { account, window } = row;
  const { usedPercent, resetsAt } = window;
  const state = windowState(window, now);
  const percent = state === "current" && usedPercent !== null ? Math.round(usedPercent) : null;
  return (
    <Row
      icon="usage"
      tone={percent === null || usedTone(percent) === "ok" ? undefined : usedTone(percent)}
      title={title}
      pill={
        <>
          {account.stale ? (
            <Pill tone="warn" icon="wait">
              Stale
            </Pill>
          ) : null}
          {percent !== null ? (
            <span className="ui-figure" data-tone={usedTone(percent)}>
              {percent}%
            </span>
          ) : null}
          {state === "unknown" ? <Unknown hint="Used share not known" /> : null}
        </>
      }
      meta={[
        resetsAt === null ? (
          "reset time —"
        ) : state === "expired" ? (
          <When key="reset" before="expired, reset " at={resetsAt} now={now} />
        ) : (
          <When key="reset" before="resets " at={resetsAt} now={now} format={futureText} />
        ),
        account.fetchedAt === null ? (
          "reading time —"
        ) : (
          <When key="read" before="read " at={account.fetchedAt} now={now} />
        ),
      ]}
      extra={
        percent === null ? null : (
          <Meter
            fraction={percent / 100}
            label={`${account.label} ${window.label} used`}
            tone={usedTone(percent)}
          />
        )
      }
    />
  );
}

const noDataName = ({ label, status }: AccountLimits) =>
  status === "error" ? `${label} (could not be read)` : label;

function AccountList({ accounts, now }: { accounts: AccountLimits[]; now: number }) {
  if (accounts.length === 0) return <EmptyState tick={false}>No subscription accounts.</EmptyState>;
  const noData = accounts.filter((account) => account.windows.length === 0);
  return (
    <>
      {accounts
        .filter((account) => account.windows.length > 0)
        .map((account) => (
          <Subsection
            key={`${account.provider}/${account.label}`}
            icon="user"
            title={account.label}
          >
            <RowList>
              {account.windows.map((window) => (
                <WindowRow
                  key={window.key}
                  title={window.label}
                  row={{ account, window }}
                  now={now}
                />
              ))}
            </RowList>
          </Subsection>
        ))}
      {noData.length > 0 ? (
        <EmptyState tick={false}>No data: {noData.map(noDataName).join(", ")}</EmptyState>
      ) : null}
    </>
  );
}

const Off = () => <EmptyState tick={false}>Limits are off</EmptyState>;

export function Limits({ limits, now }: { limits: LimitsResponse; now: number }) {
  if (limits.off) return <Off />;
  return (
    <Part part={limits.limits} now={now}>
      {(accounts) => <AccountList accounts={accounts} now={now} />}
    </Part>
  );
}

export function LimitsSummary({ limits, now }: { limits: LimitsResponse; now: number }) {
  if (limits.off) return <Off />;
  return (
    <Part part={limits.limits} now={now}>
      {(accounts) => {
        const rows = worstFirst(accounts, now);
        if (rows.length === 0) return <EmptyState tick={false}>No readings.</EmptyState>;
        return (
          <RowList>
            {rows.map((row) => (
              <WindowRow
                key={`${row.account.provider}/${row.account.label}/${row.window.key}`}
                title={`${row.account.label} · ${row.window.label}`}
                row={row}
                now={now}
              />
            ))}
          </RowList>
        );
      }}
    </Part>
  );
}

const PACE_LEVELS: Record<PaceLevel, readonly [Tone, string]> = {
  ok: ["ok", "OK"],
  slow: ["warn", "Slow"],
  stop: ["bad", "Stop"],
};

export function formatRoom(room: number): string {
  const rounded = Number(room.toFixed(1));
  if (rounded === 0) return "on share";
  return `${Math.abs(rounded)} pts ${rounded > 0 ? "under share" : "over share"}`;
}

function PaceLevelPill({ level, known }: { level: Open<PaceLevel>; known: boolean }) {
  if (!known) {
    return (
      <Pill tone="neutral" icon="unknown">
        Unknown
      </Pill>
    );
  }
  const matched = Object.hasOwn(PACE_LEVELS, level) ? PACE_LEVELS[level as PaceLevel] : undefined;
  if (!matched) {
    return (
      <Pill tone="neutral" icon={null}>
        {level}
      </Pill>
    );
  }
  return <Pill tone={matched[0]}>{matched[1]}</Pill>;
}

function PaceRow({ sub, now }: { sub: SubscriptionPace; now: number }) {
  const rail = sub.known
    ? sub.level === "slow"
      ? "warn"
      : sub.level === "stop"
        ? "bad"
        : undefined
    : undefined;
  const meta: ReactNode[] = [];
  const fullUntilMs = unixMs(sub.fullUntil);
  if (fullUntilMs !== null && fullUntilMs > now) {
    meta.push(
      <When
        key="full"
        before="short window full until "
        at={fullUntilMs}
        now={now}
        format={futureText}
      />,
    );
  }
  const pinnedUntilMs = unixMs(sub.pinnedUntil);
  if (pinnedUntilMs !== null && pinnedUntilMs > now) {
    meta.push(
      <When
        key="pinned"
        before={`set to ${sub.level} by hand until `}
        at={pinnedUntilMs}
        now={now}
        format={futureText}
      />,
    );
  }
  if (sub.known && sub.used !== null) {
    meta.push(`${Math.round(sub.used)}% used`);
  }
  if (sub.resetsAt !== null) {
    meta.push(
      <When key="reset" before="resets " at={unixMs(sub.resetsAt)} now={now} format={futureText} />,
    );
  }
  if (sub.fetchedAt !== null) {
    meta.push(<When key="read" before="read " at={unixMs(sub.fetchedAt)} now={now} />);
  }
  return (
    <Row
      icon="timer"
      tone={rail}
      title={sub.subscription}
      pill={<PaceLevelPill level={sub.level} known={sub.known} />}
      age={
        sub.known ? (
          sub.room !== null ? (
            formatRoom(sub.room)
          ) : (
            <Unknown hint="Weekly room not known" />
          )
        ) : null
      }
      meta={meta}
    />
  );
}

export function WeeklyPace({ work, now }: { work: WorkResponse | null; now: number }) {
  if (!work?.work?.ok) return null;
  const subscriptions = work.work.data.subscriptions;
  if (!subscriptions || subscriptions.length === 0) return null;
  return (
    <Subsection title="Weekly pace" icon="timer">
      <RowList>
        {subscriptions.map((sub) => (
          <PaceRow key={sub.subscription} sub={sub} now={now} />
        ))}
      </RowList>
    </Subsection>
  );
}
