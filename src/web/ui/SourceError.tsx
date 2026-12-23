import { Disclosure } from "./Disclosure";

interface SourceErrorProps {
  source: string;
  command: string;
  message: string;
  since?: string;
}

export function SourceError({ source, command, message, since }: SourceErrorProps) {
  return (
    <div
      className="ui-source-error"
      data-tone={since ? "warn" : "bad"}
      role={since ? undefined : "alert"}
    >
      <div className="ui-source-error-line">
        <strong>
          {since ? `${source} data stale since ${since}` : `${source} data unavailable`}
        </strong>
        <code className="ui-mono">{command}</code>
      </div>
      <Disclosure summary="Error details">
        <pre>{message}</pre>
      </Disclosure>
    </div>
  );
}
