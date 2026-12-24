const whole = new Intl.NumberFormat("en-US");
const short = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 });
const dollars = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });

const SHORTEN_FROM = 10_000;

export const compact = (value: number): string => short.format(value);

export const money = (value: number, partial: boolean): string =>
  `${dollars.format(value)}${partial ? "+" : ""}`;

export function Tokens({ value }: { value: number }) {
  const full = whole.format(value);
  if (value < SHORTEN_FROM) return full;
  return (
    <span title={full}>
      <span aria-hidden="true">{compact(value)}</span>
      <span className="ui-hidden">{full}</span>
    </span>
  );
}
