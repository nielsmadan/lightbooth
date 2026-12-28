import { type ChildProcess, spawn } from "node:child_process";
import { constants } from "node:os";

export interface RunRequest {
  executable: string;
  args: string[];
  stdin?: string;
  env?: Record<string, string | undefined>;
  timeoutMs: number;
}

export interface RunResult {
  exitCode: number;
  stdout: string;
  stderr: string;
}

export type RunErrorCode = "ETIMEDOUT" | "EMAXBUFFER" | "ECLOSED";

export class RunError extends Error {
  readonly code: RunErrorCode;

  constructor(code: RunErrorCode, message: string) {
    super(message);
    this.name = "RunError";
    this.code = code;
  }
}

export interface SupervisedChild {
  result: Promise<RunResult>;
  kill(): void;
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
  } catch (error) {
    // macOS reports EPERM instead of ESRCH for a group whose members are all zombies.
    const code = (error as NodeJS.ErrnoException).code;
    if (code !== "ESRCH" && code !== "EPERM") throw error;
  }
}

export function superviseChild(
  req: RunRequest,
  limits: { remainingMs: number; maxOutputBytes: number },
): SupervisedChild {
  const child = spawn(req.executable, req.args, {
    stdio: [req.stdin === undefined ? "ignore" : "pipe", "pipe", "pipe"],
    detached: true,
    env: mergeEnv(process.env, req.env ?? {}),
  });

  const result = new Promise<RunResult>((resolve, reject) => {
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
      limits.remainingMs,
    );

    const collect = (name: "stdout" | "stderr", chunks: Buffer[]) => (chunk: Buffer) => {
      sizes[name] += chunk.length;
      if (sizes[name] > limits.maxOutputBytes) {
        abort(new RunError("EMAXBUFFER", `${name} exceeded ${limits.maxOutputBytes} bytes`));
        return;
      }
      chunks.push(chunk);
    };
    child.stdout?.on("data", collect("stdout", stdout));
    child.stderr?.on("data", collect("stderr", stderr));

    if (req.stdin !== undefined) {
      // A child can exit before it reads the pipe. Its exit code still decides the result.
      child.stdin?.on("error", () => {});
      child.stdin?.end(req.stdin);
    }

    child.on("error", (error) => finish(() => reject(error)));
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

  return {
    result,
    kill: () => killGroup(child),
  };
}
