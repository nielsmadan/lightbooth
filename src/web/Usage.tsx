import type { QuotaWindow, UsageResponse, UsageTotals } from "../shared/api";
import { Part } from "./Part";
import { clockTime, until } from "./time";

const number = new Intl.NumberFormat("en-US");

function cost(value: number | null, partial: boolean): string {
  if (value === null) return "n/a";
  return `$${value.toFixed(2)}${partial ? "+" : ""}`;
}

function Bar({ fraction, label }: { fraction: number; label: string }) {
  const percent = Math.min(100, Math.max(0, fraction * 100));
  return (
    // biome-ignore lint/a11y/useSemanticElements: <meter> cannot be styled as the custom bar
    <span
      className="bar"
      role="meter"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(percent)}
    >
      <span className="fill" style={{ width: `${percent}%` }} />
    </span>
  );
}

function Totals({ totals }: { totals: UsageTotals }) {
  const peak = Math.max(1, ...totals.perDay.map((d) => d.tokens));
  return (
    <>
      <p className="totals">
        <strong>{number.format(totals.tokens)}</strong> tokens,{" "}
        <strong>{cost(totals.cost, totals.costPartial)}</strong>
        {totals.costPartial ? <span className="badge">partial</span> : null}
        <span className="muted"> since {totals.since.slice(0, 10)}</span>
      </p>
      <h4>Per day</h4>
      <ul className="bars days">
        {totals.perDay.map((d) => (
          <li key={d.day}>
            <span className="label">{d.day}</span>
            <Bar fraction={d.tokens / peak} label={`tokens on ${d.day}`} />
            <span className="value">{number.format(d.tokens)}</span>
          </li>
        ))}
      </ul>
      <h4>Per harness</h4>
      <ul className="plain">
        {totals.perHarness.map((h) => (
          <li key={h.harness}>
            <strong>{h.harness}</strong> {number.format(h.tokens)} tokens,{" "}
            {cost(h.cost, h.costPartial)}
          </li>
        ))}
      </ul>
    </>
  );
}

function Quotas({ quotas, now }: { quotas: QuotaWindow[]; now: number }) {
  if (quotas.length === 0) return <p className="muted">No quota windows.</p>;
  return (
    <ul className="bars quotas">
      {quotas.map((q) => (
        <li key={`${q.harness}/${q.window}`}>
          <span className="label">
            {q.harness} {q.window}
          </span>
          <Bar fraction={q.usedPercent / 100} label={`${q.harness} ${q.window} used`} />
          <span className="value">{Math.round(q.usedPercent)}%</span>
          <span className="muted" title={clockTime(q.resetsAt)}>
            resets {until(q.resetsAt, now)}
          </span>
        </li>
      ))}
    </ul>
  );
}

export function Usage({ usage, now }: { usage: UsageResponse; now: number }) {
  return (
    <section className="usage" aria-labelledby="usage-h">
      <h2 id="usage-h">Usage</h2>
      {usage.paused ? (
        <p>Usage is paused</p>
      ) : (
        <>
          <Part part={usage.totals} now={now}>
            {(totals) => <Totals totals={totals} />}
          </Part>
          <h3>Quotas</h3>
          <Part part={usage.quotas} now={now}>
            {(quotas) => <Quotas quotas={quotas} now={now} />}
          </Part>
        </>
      )}
    </section>
  );
}
