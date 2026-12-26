import { type KeyboardEvent, type ReactNode, useRef, useState } from "react";

export interface BarSeries {
  label: string;
  total: ReactNode;
}

export interface Bar {
  id: string;
  label: string;
  values: readonly number[] | null;
  readout: ReactNode;
  description: string;
}

interface StackedBarsProps {
  label: string;
  series: readonly BarSeries[];
  bars: readonly Bar[];
  peakLabel: ReactNode;
}

const LABELLED_BARS = 7;
const sum = (values: readonly number[]) => values.reduce((total, value) => total + value, 0);

function Segments({ values }: { values: readonly number[] }) {
  return values.map((value, index) =>
    value > 0 ? (
      // biome-ignore lint/suspicious/noArrayIndexKey: the index is the series
      <span key={index} data-series={index + 1} style={{ flexGrow: value }} />
    ) : null,
  );
}

function Columns({ label, bars, peakLabel }: Omit<StackedBarsProps, "series">) {
  const [chosen, setChosen] = useState<string | null>(null);
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);
  const found = bars.findIndex(({ id }) => id === chosen);
  const active = found === -1 ? bars.length - 1 : found;
  const peak = Math.max(1, ...bars.map(({ values }) => sum(values ?? [])));
  const step = (event: KeyboardEvent, index: number) => {
    const by = event.key === "ArrowLeft" ? -1 : event.key === "ArrowRight" ? 1 : 0;
    if (by === 0) return;
    event.preventDefault();
    buttons.current[index + by]?.focus();
  };
  return (
    <>
      <p className="ui-stacked-readout">{bars[active]?.readout}</p>
      <div className="ui-stacked-peak">{peakLabel}</div>
      <fieldset className="ui-stacked-plot">
        <legend className="ui-hidden">{label}</legend>
        {bars.map((bar, index) => (
          <button
            key={bar.id}
            ref={(node) => {
              buttons.current[index] = node;
            }}
            type="button"
            className="ui-stacked-day"
            tabIndex={index === active ? 0 : -1}
            aria-label={bar.description}
            data-active={index === active || undefined}
            onPointerEnter={() => setChosen(bar.id)}
            onFocus={() => setChosen(bar.id)}
            onClick={() => setChosen(bar.id)}
            onKeyDown={(event) => step(event, index)}
          >
            {bar.values === null ? (
              <span className="ui-stacked-gap" />
            ) : (
              <span
                className="ui-stacked-column"
                style={{ height: `${(sum(bar.values) / peak) * 100}%` }}
              >
                <Segments values={bar.values} />
              </span>
            )}
          </button>
        ))}
      </fieldset>
      <div
        className="ui-stacked-axis"
        data-even={bars.length <= LABELLED_BARS || undefined}
        aria-hidden="true"
      >
        {(bars.length <= LABELLED_BARS ? bars : [bars[0], bars.at(-1)]).map((bar) => (
          <span key={bar?.id}>{bar?.label}</span>
        ))}
      </div>
    </>
  );
}

export function StackedBars({ label, series, bars, peakLabel }: StackedBarsProps) {
  const [only] = bars;
  return (
    <div className="ui-stacked">
      <ul className="ui-stacked-legend">
        {series.map((entry, index) => (
          <li key={entry.label} data-series={index + 1}>
            <span>{entry.label}</span>
            <strong>{entry.total}</strong>
          </li>
        ))}
      </ul>
      {bars.length === 1 && only ? (
        <>
          <p className="ui-stacked-readout">{only.readout}</p>
          {only.values === null ? null : (
            <div className="ui-stacked-single" role="img" aria-label={only.description}>
              <Segments values={only.values} />
            </div>
          )}
        </>
      ) : (
        <Columns label={label} bars={bars} peakLabel={peakLabel} />
      )}
    </div>
  );
}
