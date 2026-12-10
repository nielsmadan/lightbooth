import type { ReactNode } from "react";
import type { Sourced } from "../shared/api";
import { ago } from "./time";

interface PartProps<T> {
  part: Sourced<T>;
  now: number;
  children: (data: T) => ReactNode;
}

export function Part<T>({ part, now, children }: PartProps<T>) {
  return (
    <div className="part">
      {part.ok ? (
        <>
          {part.stale ? (
            <p className="stale">
              stale since {ago(part.fetchedAt, now)}: <code>{part.stale.command}</code>{" "}
              {part.stale.message}
            </p>
          ) : null}
          {children(part.data)}
        </>
      ) : (
        <div className="error-box" role="alert">
          <code>{part.error.command}</code>
          <span>{part.error.message}</span>
        </div>
      )}
      {part.warnings.length > 0 ? (
        <ul className="warnings">
          {part.warnings.map((warning, index) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: warnings are an ordered, static list
            <li key={index}>{warning}</li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
