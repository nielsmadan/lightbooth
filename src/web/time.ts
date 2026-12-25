export function serverNow(serverTime: string, receivedAt: number, localNow: number): number {
  return Date.parse(serverTime) + Math.max(0, localNow - receivedAt);
}

function elapsed(iso: string, nowMs: number): string {
  const seconds = Math.max(0, Math.floor((nowMs - Date.parse(iso)) / 1000));
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return `${hours} h`;
  return `${Math.floor(hours / 24)} d`;
}

export function ago(iso: string, nowMs: number): string {
  return `${elapsed(iso, nowMs)} ago`;
}

export function waitingAge(since: string | null, nowMs: number): string | null {
  if (since === null || Number.isNaN(Date.parse(since))) return null;
  return `waiting ${elapsed(since, nowMs)}`;
}

export function until(iso: string, nowMs: number): string {
  const remaining = Date.parse(iso) - nowMs;
  if (remaining <= 0) return "now";
  const minutes = Math.round(remaining / 60000);
  if (minutes < 1) return "in <1 min";
  if (minutes < 60) return `in ${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return `in ${hours} h`;
  return `in ${Math.floor(hours / 24)} d`;
}

export function clockTime(iso: string, locale?: string, timeZone?: string): string {
  return new Date(iso).toLocaleString(locale, {
    timeZone,
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

const WEEKDAY_CLEAR_MS = 6 * 86_400_000;

export function dayTime(iso: string, nowMs: number, locale?: string, timeZone?: string): string {
  const at = Date.parse(iso);
  if (Number.isNaN(at)) return "an unknown time";
  if (at - nowMs > WEEKDAY_CLEAR_MS) return clockTime(iso, locale, timeZone);
  return new Date(at).toLocaleString(locale, {
    timeZone,
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function unixIso(seconds: number): string {
  return new Date(seconds * 1000).toISOString();
}

export function unixAgo(at: number | null, nowMs: number): string {
  return at === null || !Number.isFinite(at) || Math.abs(at) > 8640000000000
    ? "at an unknown time"
    : ago(unixIso(at), nowMs);
}

export function duration(ms: number): string {
  if (ms < 1000) return `${Math.max(0, Math.round(ms))} ms`;
  const seconds = ms / 1000;
  if (seconds < 60) return `${seconds.toFixed(seconds < 10 ? 1 : 0)} s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes} min ${Math.round(seconds % 60)} s`;
  return `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
}
