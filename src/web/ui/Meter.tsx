import type { Tone } from "./tone";

interface MeterProps {
  fraction: number;
  label: string;
  tone?: Extract<Tone, "ok" | "warn" | "bad">;
}

export function Meter({ fraction, label, tone }: MeterProps) {
  const percent = Math.min(100, Math.max(0, fraction * 100));
  return (
    // biome-ignore lint/a11y/useSemanticElements: <meter> cannot be styled as the custom bar
    <span
      className="ui-meter"
      data-tone={tone}
      role="meter"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(percent)}
    >
      <span className="ui-meter-fill" style={{ width: `${percent}%` }} />
    </span>
  );
}
