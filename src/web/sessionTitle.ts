import type { SessionView } from "../shared/api";
import { clockTime } from "./time";

export const isUntitled = ({ title }: SessionView) => !title?.trim();

export function sessionTitle(session: SessionView): string {
  const { title, harness, repo, startedAt } = session;
  if (title && !isUntitled(session)) return title;
  const parts = [repo, startedAt ? `started ${clockTime(startedAt)}` : null].filter(Boolean);
  return parts.length > 0 ? [harness, ...parts].join(" · ") : `${harness} session`;
}
