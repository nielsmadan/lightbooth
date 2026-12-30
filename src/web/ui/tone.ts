import type { IconName } from "./Icon";

export type Tone = "attention" | "ok" | "warn" | "bad" | "neutral" | "info";
export type Domain = "prs" | "tasks" | "fleet" | "clock" | "usage" | "standards" | "models";

export const TONE_ICONS: Partial<Record<Tone, IconName>> = {
  attention: "bell",
  ok: "check",
  warn: "alert",
  bad: "x",
};
