import { z } from "zod";
import { HARNESSES, type Harness, type UsageHomeView } from "../shared/api";
import { expandHome, replaceHome } from "./paths";

export const HARNESS_HOMES: Record<Harness, { defaultDir: string; env: string }> = {
  claude: { defaultDir: "~/.claude", env: "CLAUDE_CONFIG_DIR" },
  codex: { defaultDir: "~/.codex", env: "CODEX_HOME" },
  pi: { defaultDir: "~/.pi/agent", env: "PI_CODING_AGENT_DIR" },
};

export const usageHomeSchema = z
  .object({ harness: z.enum(HARNESSES), dir: z.string().min(1) })
  .strict();

export type UsageHome = z.output<typeof usageHomeSchema>;

export type ResolveDir = (path: string) => string | null;

export function usageHomeProblem(
  homes: readonly UsageHome[],
  homeDir: string,
  resolveDir: ResolveDir,
): string | null {
  const shown = (path: string) => replaceHome(path, homeDir);
  const resolved = homes.map((home) => ({ ...home, real: resolveDir(home.dir) }));
  const missing = resolved.find((home) => home.real === null);
  if (missing) return `usage home is not a directory: ${shown(missing.dir)}`;
  const reals = resolved.map((home) => home.real);
  const duplicate = resolved.find((home, i) => reals.indexOf(home.real) !== i);
  if (duplicate) return `usage homes resolve to the same directory: ${shown(duplicate.dir)}`;
  const defaultReal = (harness: Harness): string => {
    const dir = expandHome(HARNESS_HOMES[harness].defaultDir, homeDir);
    return resolveDir(dir) ?? dir;
  };
  const isDefault = resolved.find((home) => home.real === defaultReal(home.harness));
  if (isDefault) {
    return `usage home ${shown(isDefault.dir)} is the default ${isDefault.harness} home, which is already counted`;
  }
  return null;
}

export function usageHomeView(home: UsageHome, homeDir: string): UsageHomeView {
  return { harness: home.harness, dir: replaceHome(home.dir, homeDir) };
}
