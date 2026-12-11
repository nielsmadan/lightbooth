import { join } from "node:path";

export function expandHome(path: string, homeDir: string): string {
  if (path === "~") return homeDir;
  if (path.startsWith("~/")) return join(homeDir, path.slice(2));
  return path;
}

export function replaceHome(text: string, homeDir: string): string {
  if (homeDir.length <= 1) return text;
  const escaped = homeDir.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return text.replace(new RegExp(`${escaped}(?![A-Za-z0-9._-])`, "g"), "~");
}
