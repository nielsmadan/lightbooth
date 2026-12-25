import type { SessionView } from "../shared/api";

export const isUntitled = ({ title }: SessionView) => !title?.trim();

export const untitledStart = (session: SessionView) =>
  isUntitled(session) ? session.startedAt : null;

export function sessionTitle(session: SessionView): string {
  const { title, harness, repo } = session;
  if (title && !isUntitled(session)) return title;
  return repo ? `${harness} · ${repo}` : `${harness} session`;
}
