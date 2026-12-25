import { When, type WhenProps } from "../When";
import { Disclosure } from "./Disclosure";
import { Icon } from "./Icon";

type SourceErrorProps = {
  command?: string;
  message: string;
  since?: Pick<WhenProps, "at" | "now">;
} & ({ source: string; heading?: never } | { heading: string; source?: never });

export function SourceError({ source, heading, command, message, since }: SourceErrorProps) {
  const title =
    heading ??
    (since ? (
      <When {...since} before={`${source} data stale since `} />
    ) : (
      `${source} data unavailable`
    ));
  const warning = Boolean(since || heading);
  return (
    <div
      className="ui-source-error"
      data-tone={warning ? "warn" : "bad"}
      role={warning ? undefined : "alert"}
    >
      <div className="ui-source-error-line">
        <Icon name={warning ? "alert" : "fail"} size={18} />
        <strong>{title}</strong>
        {command ? <code className="ui-mono">{command}</code> : null}
      </div>
      <Disclosure summary="Error details">
        <pre>{message}</pre>
      </Disclosure>
    </div>
  );
}
