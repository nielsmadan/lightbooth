import type { Pull, PullsSnapshot } from "../shared/api";

export type Row = { repo: string; displayRepo: string; pull: Pull };

export const forYou = (pull: Pull, maintainer: string | null) =>
  pull.waitingFor.kind === "maintainer" ||
  (pull.waitingFor.kind === "merge" && maintainer !== null && pull.waitingFor.who === maintainer);

export const isActive = ({ pull }: Row) => pull.state === "open" || pull.state === "draft";

export const safePullUrl = (pull: Pull) =>
  pull.url.startsWith("https://github.com/") ? pull.url : undefined;

export const reviewText = (text: string) =>
  text.replaceAll("`", "").replace(/^\s*yes\s*[-–—]\s*/i, "");

export const hasUnreadRepos = (snapshot: PullsSnapshot, warnings: string[]) =>
  warnings.length > 0 || snapshot.repos.some((repo) => repo.readAt === null || !repo.complete);

export function pullRows(snapshot: PullsSnapshot): Row[] {
  const names = snapshot.repos.map((repo) => repo.repo.split("/").at(-1) ?? repo.repo);
  return snapshot.repos.flatMap((repo, index) => {
    const name = names[index] ?? repo.repo;
    const unique = names.filter((other) => other.toLowerCase() === name.toLowerCase()).length === 1;
    return repo.pulls.map((pull) => ({
      repo: repo.repo,
      displayRepo: unique ? name : repo.repo,
      pull,
    }));
  });
}
