import type { AccountLimits, LimitsResponse } from "../shared/api";
import { type LimitRow, usedTone, windowState, worstFirst } from "./limitRows";
import { Part } from "./Part";
import { futureText } from "./time";
import { EmptyState, Meter, Pill, Row, RowList, Subsection, Unknown } from "./ui";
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
