import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { SourceFailure } from "../../src/server/errors";
import type { Runner, RunRequest, RunResult } from "../../src/server/run";

export function fixtureText(name: string): string {
  return readFileSync(resolve(import.meta.dirname, "../fixtures", name), "utf8");
}

export function fixture(name: string): unknown {
  return JSON.parse(fixtureText(name));
}

export const ok = (stdout: string): RunResult => ({ exitCode: 0, stdout, stderr: "" });

export function fakeRunner(respond: (req: RunRequest) => RunResult | Error | Promise<RunResult>) {
  const calls: RunRequest[] = [];
  const runner: Runner = async (req) => {
    calls.push(req);
    const result = await respond(req);
    if (result instanceof Error) throw result;
    return result;
  };
  return { runner, calls };
}

export async function failureOf(promise: Promise<unknown>): Promise<SourceFailure> {
  const error = await promise.then(
    () => null,
    (e: unknown) => e,
  );
  if (!(error instanceof SourceFailure)) throw new Error(`expected SourceFailure, got ${error}`);
  return error;
}
