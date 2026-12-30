const full = new Intl.NumberFormat("en-US");
const short = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 });
const wholeUsd = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  maximumFractionDigits: 0,
});
const centsUsd = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});
const taskUsd = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  minimumFractionDigits: 2,
  maximumFractionDigits: 4,
});
const percent = new Intl.NumberFormat("en-US", { style: "percent" });

const SHORTEN_FROM = 10_000;
const ROUND_USD_FROM = 100;

export const whole = (value: number): string => full.format(value);

export const compact = (value: number): string => short.format(value);

export const sharePercent = (fraction: number): string =>
  fraction > 0 && fraction < 0.01 ? "<1%" : percent.format(fraction);

export function dollars(value: number): string {
  if (value > 0 && value < 0.01) return "<$0.01";
  return value >= ROUND_USD_FROM ? wholeUsd.format(value) : centsUsd.format(value);
}

export const exactDollars = (value: number): string => centsUsd.format(value);

export function taskDollars(value: number): string {
  if (value === 0) return "$0";
  if (value > 0 && value < 0.0001) return "<$0.0001";
  return value < 1 ? taskUsd.format(value) : centsUsd.format(value);
}

export function costText(amount: number | null, partial: boolean): string {
  if (amount === null) return "no price";
  return partial ? `at least ${dollars(amount)}` : dollars(amount);
}

export function Cost({ amount, partial }: { amount: number | null; partial: boolean }) {
  if (amount === null) return "no price";
  const shown = dollars(amount);
  const exact = exactDollars(amount);
  const prefix = partial ? "at least " : "";
  if (shown === exact) return `${prefix}${shown}`;
  return (
    <span title={`${prefix}${exact}`}>
      <span aria-hidden="true">
        {prefix}
        {shown}
      </span>
      <span className="ui-hidden">
        {prefix}
        {exact}
      </span>
    </span>
  );
}

export function Tokens({ value }: { value: number }) {
  const text = whole(value);
  if (value < SHORTEN_FROM) return text;
  return (
    <span title={text}>
      <span aria-hidden="true">{compact(value)}</span>
      <span className="ui-hidden">{text}</span>
    </span>
  );
}
