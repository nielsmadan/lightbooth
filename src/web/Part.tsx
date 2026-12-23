import type { ReactNode } from "react";
import type { Sourced, SourceName } from "../shared/api";
import { ago } from "./time";
import { SourceError } from "./ui";

const SOURCE_LABELS: Record<SourceName, string> = {
  slimemold: "Slime Mold",
  bellhop: "Bellhop",
  callboard: "Callboard",
  hooklinesinker: "Hooklinesinker",
  ringleader: "Ringleader",
};

interface PartProps<T> {
  part: Sourced<T>;
  now: number;
  children: (data: T) => ReactNode;
}

export function Part<T>({ part, now, children }: PartProps<T>) {
  return (
    <div className="ui-part">
      {part.ok ? (
        <>
          {part.stale ? (
            <SourceError
              source={SOURCE_LABELS[part.stale.source]}
              command={part.stale.command}
              message={part.stale.message}
              since={ago(part.fetchedAt, now)}
            />
          ) : null}
          {children(part.data)}
        </>
      ) : (
        <SourceError
          source={SOURCE_LABELS[part.error.source]}
          command={part.error.command}
          message={part.error.message}
        />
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
