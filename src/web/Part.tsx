import type { ReactNode } from "react";
import type { Sourced, SourceName } from "../shared/api";
import { plural } from "./pills";
import { ago } from "./time";
import { Disclosure, SourceError } from "./ui";

const SOURCE_LABELS: Record<SourceName, string> = {
  slimemold: "Slime Mold",
  bellhop: "Bellhop",
  callboard: "Callboard",
  hooklinesinker: "Hooklinesinker",
  ringleader: "Ringleader",
};

export function Warnings({ warnings }: { warnings: string[] }) {
  if (warnings.length === 0) return null;
  return (
    <Disclosure
      summary={
        <span className="ui-warn-text">
          Data may be incomplete ({plural(warnings.length, "warning")})
        </span>
      }
    >
      <ul className="ui-warnings">
        {warnings.map((warning, index) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: warnings are an ordered, static list
          <li key={index}>{warning}</li>
        ))}
      </ul>
    </Disclosure>
  );
}

interface PartProps<T> {
  part: Sourced<T>;
  now: number;
  children: (data: T) => ReactNode;
}

export function Part<T>({ part, now, children }: PartProps<T>) {
  return (
    <div className="ui-part">
      <Warnings warnings={part.warnings} />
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
    </div>
  );
}
