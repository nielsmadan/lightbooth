import type { SourceName } from "../shared/api";
import {
  RunError,
  type RunRequest,
  type RunResult,
  type SupervisedChild,
  superviseChild,
} from "./child";
import type { Config } from "./config";
import { createSlotPool, type SlotPool } from "./pool";

export { RunError, type RunErrorCode, type RunRequest, type RunResult } from "./child";

export const MAX_OUTPUT_BYTES = 16 * 1024 * 1024;
export const COMMAND_TIMEOUT_MS = 15_000;

export function sourceSlots(config: Config): Record<SourceName, number> {
  return {
    bellhop: 2,
    hooklinesinker: 2,
    // one history per clock DM
    callboard: 4,
    // one rl usage for the default homes, one per extra home, and rl usage windows
    ringleader: config.usage.homes.length + 2,
    slimemold: 3,
  };
}

export type Runner = (req: RunRequest) => Promise<RunResult>;

interface Supervisor {
  isClosed(): boolean;
  run(req: RunRequest, remainingMs: number): Promise<RunResult>;
  shutdown(): void;
}

function createSupervisor(): Supervisor {
  const live = new Set<SupervisedChild>();
  let closed = false;
  return {
    isClosed: () => closed,
    run: (req, remainingMs) => {
      const child = superviseChild(req, { remainingMs, maxOutputBytes: MAX_OUTPUT_BYTES });
      live.add(child);
      return child.result.finally(() => live.delete(child));
    },
    shutdown: () => {
      closed = true;
      for (const child of live) child.kill();
    },
  };
}

const slotTimeout = (req: RunRequest): RunError =>
  new RunError("ETIMEDOUT", `timed out after ${req.timeoutMs} ms waiting for a runner slot`);

function pooledRunner(pool: SlotPool, supervisor: Supervisor): Runner {
  return async (req) => {
    const deadline = Date.now() + req.timeoutMs;
    const release = await pool.acquire(req.timeoutMs);
    if (release === null) throw slotTimeout(req);
    try {
      if (supervisor.isClosed()) throw new RunError("ECLOSED", "runner is shutting down");
      const remainingMs = deadline - Date.now();
      if (remainingMs <= 0) throw slotTimeout(req);
      return await supervisor.run(req, remainingMs);
    } finally {
      release();
    }
  };
}

export function createSourceRunners<S extends string>(
  slots: Record<S, number>,
): { runners: Record<S, Runner>; shutdown(): void } {
  const supervisor = createSupervisor();
  const runners = Object.fromEntries(
    Object.entries<number>(slots).map(([source, size]) => [
      source,
      pooledRunner(createSlotPool(size), supervisor),
    ]),
  ) as Record<S, Runner>;
  return { runners, shutdown: supervisor.shutdown };
}
