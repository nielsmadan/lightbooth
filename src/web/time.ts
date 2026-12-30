export function serverNow(serverTime: string, receivedAt: number, localNow: number): number {
  return Date.parse(serverTime) + Math.max(0, localNow - receivedAt);
}

const MINUTE_MS = 60_000;
const DAY_MS = 86_400_000;
const WEEK_MS = 7 * DAY_MS;
const WEEKDAY_CLEAR_MS = 6 * DAY_MS;

// An ISO string or milliseconds since the epoch.
export type Instant = string | number;

export type TimeFormat = (ms: number, now: number, locale?: string, timeZone?: string) => string;

export function instantMs(at: Instant | null): number | null {
  if (at === null) return null;
  const ms = new Date(at).getTime();
  return Number.isNaN(ms) ? null : ms;
}

export const unixMs = (seconds: number | null): number | null =>
  seconds === null ? null : seconds * 1000;

function elapsed(ms: number, now: number): string {
  // Clocks differ slightly, so a past event may carry a stamp just ahead of now.
  const seconds = Math.max(0, Math.floor((now - ms) / 1000));
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return `${hours} h`;
  return `${Math.floor(hours / 24)} d`;
}

const localDate = (ms: number, locale?: string, timeZone?: string) =>
  new Date(ms).toLocaleString(locale, { timeZone, month: "short", day: "numeric" });

export const dayText = (day: string, locale?: string): string =>
  localDate(Date.parse(day), locale, "UTC");

const localDateTime = (ms: number, locale?: string, timeZone?: string) =>
  new Date(ms).toLocaleString(locale, {
    timeZone,
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });

const localTime = (ms: number, weekday: boolean, locale?: string, timeZone?: string) =>
  new Date(ms).toLocaleString(locale, {
    timeZone,
    weekday: weekday ? "short" : undefined,
    hour: "2-digit",
    minute: "2-digit",
  });

export const pastText: TimeFormat = (ms, now, locale, timeZone) =>
  now - ms > WEEK_MS ? localDate(ms, locale, timeZone) : `${elapsed(ms, now)} ago`;

export const waitingText: TimeFormat = (ms, now, locale, timeZone) =>
  now - ms > WEEK_MS
    ? `waiting since ${localDate(ms, locale, timeZone)}`
    : `waiting ${elapsed(ms, now)}`;

export const logText: TimeFormat = (ms, now, locale, timeZone) => {
  const age = now - ms;
  if (age <= DAY_MS) return pastText(ms, now, locale, timeZone);
  const absolute = localDateTime(ms, locale, timeZone);
  return age > WEEK_MS ? absolute : `${elapsed(ms, now)} ago · ${absolute}`;
};

export const datedText: TimeFormat = (ms, now, locale, timeZone) =>
  `${localDateTime(ms, locale, timeZone)} · ${elapsed(ms, now)} ago`;

function remaining(ms: number): string {
  const minutes = Math.round(ms / MINUTE_MS);
  if (minutes < 1) return "in <1 min";
  if (minutes < 60) return `in ${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return `in ${hours} h`;
  return `in ${Math.floor(hours / 24)} d`;
}

export const futureText: TimeFormat = (ms, now, locale, timeZone) => {
  if (ms <= now) return pastText(ms, now, locale, timeZone);
  const today = localDate(ms, locale, timeZone) === localDate(now, locale, timeZone);
  const absolute =
    ms - now > WEEKDAY_CLEAR_MS
      ? localDateTime(ms, locale, timeZone)
      : localTime(ms, !today, locale, timeZone);
  return `${remaining(ms - now)} · ${absolute}`;
};

export const fullTime = (ms: number, locale?: string, timeZone?: string): string =>
  new Date(ms).toLocaleString(locale, {
    timeZone,
    weekday: "short",
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    timeZoneName: "short",
  });

export function duration(ms: number): string {
  if (ms < 1000) return `${Math.max(0, Math.round(ms))} ms`;
  const seconds = ms / 1000;
  if (seconds < 60) return `${seconds.toFixed(seconds < 10 ? 1 : 0)} s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes} min ${Math.round(seconds % 60)} s`;
  return `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
}
