const full = new Intl.NumberFormat("en-US");
const short = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 });

const SHORTEN_FROM = 10_000;

export const whole = (value: number): string => full.format(value);

export const compact = (value: number): string => short.format(value);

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
