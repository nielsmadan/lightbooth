import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { RunResult } from "../../src/server/run";

export function fixtureText(name: string): string {
  return readFileSync(resolve(import.meta.dirname, "../fixtures", name), "utf8");
}

export function fixture(name: string): unknown {
  return JSON.parse(fixtureText(name));
}

export const ok = (stdout: string): RunResult => ({ exitCode: 0, stdout, stderr: "" });
