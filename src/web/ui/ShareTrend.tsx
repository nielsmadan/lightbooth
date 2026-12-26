import { type KeyboardEvent, type ReactNode, useRef, useState } from "react";

export interface TrendPoint {
  id: string;
  label: string;
  fraction: number | null;
  fallback?: boolean;
  readout: ReactNode;
  description: string;
}

interface ShareTrendProps {
  title: string;
  label: string;
  points: readonly TrendPoint[];
  note?: ReactNode;
}

const LABELLED_POINTS = 7;

export function ShareTrend({ title, label, points, note }: ShareTrendProps) {
  const [chosen, setChosen] = useState<string | null>(null);
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);
  const found = points.findIndex(({ id }) => id === chosen);
  const active = found === -1 ? points.length - 1 : found;
  const step = (event: KeyboardEvent, index: number) => {
    const by = event.key === "ArrowLeft" ? -1 : event.key === "ArrowRight" ? 1 : 0;
    if (by === 0) return;
    event.preventDefault();
    buttons.current[index + by]?.focus();
  };
  return (
    <div className="ui-trend">
      <div className="ui-trend-head">
        <span className="ui-trend-title">{title}</span>
        <p className="ui-trend-readout">{points[active]?.readout}</p>
      </div>
      <div className="ui-trend-scale" aria-hidden="true">
        100%
      </div>
      <fieldset className="ui-trend-plot">
        <legend className="ui-hidden">{label}</legend>
        {points.map((point, index) => (
          <button
            key={point.id}
            ref={(node) => {
              buttons.current[index] = node;
            }}
            type="button"
            className="ui-trend-day"
            tabIndex={index === active ? 0 : -1}
            aria-label={point.description}
            data-active={index === active || undefined}
            onPointerEnter={() => setChosen(point.id)}
            onFocus={() => setChosen(point.id)}
            onClick={() => setChosen(point.id)}
            onKeyDown={(event) => step(event, index)}
          >
            {point.fraction === null ? (
              <span className="ui-trend-gap" />
            ) : (
              <span
                className="ui-trend-bar"
                data-zero={point.fraction === 0 || undefined}
                data-fallback={point.fallback || undefined}
                style={{ height: `${Math.max(0, Math.min(1, point.fraction)) * 100}%` }}
              />
            )}
          </button>
        ))}
      </fieldset>
      <div
        className="ui-stacked-axis"
        data-even={points.length <= LABELLED_POINTS || undefined}
        aria-hidden="true"
      >
        {(points.length <= LABELLED_POINTS ? points : [points[0], points.at(-1)]).map((point) => (
          <span key={point?.id}>{point?.label}</span>
        ))}
      </div>
      {note ? <p className="ui-muted">{note}</p> : null}
    </div>
  );
}
