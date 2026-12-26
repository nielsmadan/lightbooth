import type { ReactNode } from "react";

export type ShareSeries = 1 | 2 | 3 | 4 | 5 | 6 | "muted";

export interface ShareSegment {
  id: string;
  label: string;
  value: number;
  detail: ReactNode;
  series: ShareSeries;
}

interface ShareBarProps {
  label: string;
  segments: readonly ShareSegment[];
}

export function ShareBar({ label, segments }: ShareBarProps) {
  const positive = segments.filter(({ value }) => value > 0);
  return (
    <div className="ui-share">
      <div className="ui-share-track" role="img" aria-label={label}>
        {positive.map((segment) => (
          <span
            key={segment.id}
            className="ui-share-segment"
            data-series={segment.series}
            style={{ flexGrow: segment.value }}
          />
        ))}
      </div>
      <ul className="ui-share-legend">
        {segments.map((segment) => (
          <li key={segment.id} className="ui-share-item" data-series={segment.series}>
            <span>{segment.label}</span>
            <strong>{segment.detail}</strong>
          </li>
        ))}
      </ul>
    </div>
  );
}
