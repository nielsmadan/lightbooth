export const DAY_MS = 86_400_000;

export function dayKey(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

export function usageSince(now: number, days: number): string {
  const today = Math.floor(now / DAY_MS) * DAY_MS;
  return dayKey(today - (days - 1) * DAY_MS);
}
