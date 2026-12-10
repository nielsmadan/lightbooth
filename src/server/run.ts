import { type ChildProcess, spawn } from "node:child_process";
import { constants } from "node:os";

export interface RunRequest {
  command: string;
  args: string[];
  env?: Record<string, string | undefined>;
  timeoutMs: number;
}

export interface RunResult {
  exitCode: number;
  stdout: string;
  stderr: string;
}

export type Runner = (req: RunRequest) => Promise<RunResult>;

type RunErrorCode = "ETIMEDOUT" | "EMAXBUFFER" | "ECLOSED";

class RunError extends Error {
  readonly code: RunErrorCode;

  constructor(code: RunErrorCode, message: string) {
    super(message);
    this.name = "RunError";
    this.code = code;
  }
}

function mergeEnv(
  base: NodeJS.ProcessEnv,
  overrides: Record<string, string | undefined>,
): NodeJS.ProcessEnv {
  const merged = { ...base, ...overrides };
  return Object.fromEntries(Object.entries(merged).filter(([, value]) => value !== undefined));
}

function exitCodeOf(code: number | null, signal: NodeJS.Signals | null): number {
  if (code !== null) return code;
  return 128 + (signal ? (constants.signals[signal] ?? 0) : 0);
}

function killGroup(child: ChildProcess): void {
  if (child.pid === undefined) return;
  try {
    process.kill(-child.pid, "SIGKILL");
  } catch {
    // the group is already gone
  }
}

export function createRunner(options: {
  maxConcurrent: number;
  maxOutputBytes: number;
}): Runner & { shutdown(): void } {
  const live = new Set<ChildProcess>();
  const waiting: (() => void)[] = [];
  let active = 0;
  let closed = false;

  const acquire = (timeoutMs: number): Promise<boolean> => {
    if (active < options.maxConcurrent) {
      active += 1;
      return Promise.resolve(true);
    }
    return new Promise((resolve) => {
      const grant = (): void => {
        clearTimeout(timer);
        resolve(true);
      };
      const timer = setTimeout(() => {
        waiting.splice(waiting.indexOf(grant), 1);
        resolve(false);
      }, timeoutMs);
      waiting.push(grant);
    });
  };

  const release = (): void => {
    const next = waiting.shift();
    if (next) next();
    else active -= 1;
  };

  const runOne = (req: RunRequest, remainingMs: number): Promise<RunResult> =>
    new Promise((resolve, reject) => {
      const child = spawn(req.command, req.args, {
        stdio: ["ignore", "pipe", "pipe"],
        detached: true,
        env: mergeEnv(process.env, req.env ?? {}),
      });
      live.add(child);
      const stdout: Buffer[] = [];
      const stderr: Buffer[] = [];
      const sizes = { stdout: 0, stderr: 0 };
      let settled = false;

      const finish = (outcome: () => void): void => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        outcome();
      };

      const abort = (error: RunError): void => {
        killGroup(child);
        finish(() => reject(error));
      };

      const timer = setTimeout(
        () => abort(new RunError("ETIMEDOUT", `timed out after ${req.timeoutMs} ms`)),
        remainingMs,
      );

      const collect = (name: "stdout" | "stderr", chunks: Buffer[]) => (chunk: Buffer) => {
        sizes[name] += chunk.length;
        if (sizes[name] > options.maxOutputBytes) {
          abort(new RunError("EMAXBUFFER", `${name} exceeded ${options.maxOutputBytes} bytes`));
          return;
        }
        chunks.push(chunk);
      };
      child.stdout?.on("data", collect("stdout", stdout));
      child.stderr?.on("data", collect("stderr", stderr));

      child.on("error", (error) => {
        live.delete(child);
        finish(() => reject(error));
      });
      child.on("exit", () => live.delete(child));
      child.on("close", (code, signal) => {
        finish(() =>
          resolve({
            exitCode: exitCodeOf(code, signal),
            stdout: Buffer.concat(stdout).toString("utf8"),
            stderr: Buffer.concat(stderr).toString("utf8"),
          }),
        );
      });
    });

  const runner = async (req: RunRequest): Promise<RunResult> => {
    const deadline = Date.now() + req.timeoutMs;
    const waitError = () =>
      new RunError("ETIMEDOUT", `timed out after ${req.timeoutMs} ms waiting for a runner slot`);
    if (!(await acquire(req.timeoutMs))) throw waitError();
    try {
      if (closed) throw new RunError("ECLOSED", "runner is shutting down");
      const remainingMs = deadline - Date.now();
      if (remainingMs <= 0) throw waitError();
      return await runOne(req, remainingMs);
    } finally {
      release();
    }
  };

  return Object.assign(runner, {
    shutdown: () => {
      closed = true;
      for (const child of live) killGroup(child);
    },
  });
}
