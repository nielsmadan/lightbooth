import { When } from "../When";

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
      <When before="updated " at={receivedAt} now={now} />
    </span>
  );
}
