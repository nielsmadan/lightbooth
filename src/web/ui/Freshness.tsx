import { ago } from "../time";

interface FreshnessProps {
  receivedAt: number | null;
  intervalMs: number;
  now: number;
}

export function Freshness({ receivedAt, intervalMs, now }: FreshnessProps) {
  if (receivedAt === null) return null;
  const late = now - receivedAt > 2 * intervalMs;
  return (
    <span className="ui-freshness" data-tone={late ? "warn" : undefined}>
      updated {ago(new Date(receivedAt).toISOString(), now)}
    </span>
  );
}
