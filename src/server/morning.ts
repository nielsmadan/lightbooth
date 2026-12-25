import { DAY_MS, dayKey } from "./usage-window";

const HOUR_MS = 3_600_000;
// The item must also be off the list when a digest goes out at 08:00.
const MIN_AWAY_MS = HOUR_MS;

function offsetAt(ms: number, timeZone: string): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    timeZoneName: "longOffset",
  }).formatToParts(ms);
  const name = parts.find(({ type }) => type === "timeZoneName")?.value ?? "";
  return name.replace("GMT", "") || "+00:00";
}

const offsetMs = (offset: string): number => -Date.parse(`1970-01-01T00:00:00${offset}`);

function morningOf(day: string, timeZone: string): string {
  const wall = Date.parse(`${day}T09:00:00Z`);
  const near = wall - offsetMs(offsetAt(wall, timeZone));
  return `${day}T09:00:00${offsetAt(near, timeZone)}`;
}

export function nextMorning(now: number, timeZone: string): string {
  const today = dayKey(now + offsetMs(offsetAt(now, timeZone)));
  const first = morningOf(today, timeZone);
  return Date.parse(first) - now >= MIN_AWAY_MS
    ? first
    : morningOf(dayKey(Date.parse(today) + DAY_MS), timeZone);
}
