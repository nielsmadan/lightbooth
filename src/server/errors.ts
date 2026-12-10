import type { SourceError, SourceName } from "../shared/api";

const MAX_STDERR_LINE = 200;

export class SourceFailure extends Error {
  readonly source: SourceName;
  readonly command: string;
  readonly exitCode: number | null;

  constructor(error: SourceError, exitCode: number | null = null) {
    super(error.message);
    this.name = "SourceFailure";
    this.source = error.source;
    this.command = error.command;
    this.exitCode = exitCode;
  }

  toSourceError(): SourceError {
    return { source: this.source, command: this.command, message: this.message };
  }
}

export function replaceHome(text: string, homeDir: string): string {
  if (homeDir.length <= 1) return text;
  const escaped = homeDir.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return text.replace(new RegExp(`${escaped}(?![A-Za-z0-9._-])`, "g"), "~");
}

export function errorPayloadMessage(json: unknown): string | null {
  if (typeof json !== "object" || json === null) return null;
  const { status, error } = json as { status?: unknown; error?: unknown };
  if (status !== "error" || typeof error !== "object" || error === null) return null;
  const { message } = error as { message?: unknown };
  return typeof message === "string" ? message : null;
}

export function parseJson(text: string): { ok: true; value: unknown } | { ok: false } {
  try {
    return { ok: true, value: JSON.parse(text) };
  } catch {
    return { ok: false };
  }
}

export function commandErrorMessage(result: {
  exitCode: number;
  stdout: string;
  stderr: string;
  homeDir: string;
}): string {
  const json = parseJson(result.stdout);
  const payloadMessage = json.ok ? errorPayloadMessage(json.value) : null;
  if (payloadMessage !== null) return replaceHome(payloadMessage, result.homeDir);
  const lastLine = result.stderr
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
    .at(-1);
  if (lastLine === undefined) return `exited with code ${result.exitCode}`;
  return replaceHome(lastLine, result.homeDir).slice(0, MAX_STDERR_LINE);
}

export function spawnErrorMessage(error: unknown, command: string, homeDir: string): string {
  const code = (error as { code?: unknown } | null)?.code;
  if (code === "ENOENT") {
    return `command not found: ${replaceHome(command, homeDir)}; set [commands] in the config or PATH in the LaunchAgent`;
  }
  const message = error instanceof Error ? error.message : String(error);
  return replaceHome(message, homeDir);
}
