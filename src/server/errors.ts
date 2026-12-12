import type { SourceError, SourceName } from "../shared/api";
import { replaceHome } from "./paths";

const MAX_STDERR_LINE = 200;

export class SourceFailure extends Error {
  readonly source: SourceName;
  readonly command: string;
  readonly exitCode: number | null;
  readonly code: string | null;

  constructor(error: SourceError, exitCode: number | null = null) {
    super(error.message);
    this.name = "SourceFailure";
    this.source = error.source;
    this.command = error.command;
    this.exitCode = exitCode;
    this.code = error.code ?? null;
  }

  toSourceError(): SourceError {
    const { source, command, message, code } = this;
    return code === null ? { source, command, message } : { source, command, message, code };
  }
}

export interface ErrorPayload {
  code: string | null;
  message: string;
}

export function errorPayload(json: unknown): ErrorPayload | null {
  if (typeof json !== "object" || json === null) return null;
  const { status, error } = json as { status?: unknown; error?: unknown };
  if (status !== "error" || typeof error !== "object" || error === null) return null;
  const { code, message } = error as { code?: unknown; message?: unknown };
  if (typeof message !== "string") return null;
  return { code: typeof code === "string" ? code : null, message };
}

export function errorPayloadMessage(json: unknown): string | null {
  return errorPayload(json)?.message ?? null;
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

export function spawnErrorMessage(error: unknown, executable: string, homeDir: string): string {
  const code = (error as { code?: unknown } | null)?.code;
  if (code === "ENOENT") {
    return `command not found: ${replaceHome(executable, homeDir)}; set [commands] in the config or PATH in the LaunchAgent`;
  }
  const message = error instanceof Error ? error.message : String(error);
  return replaceHome(message, homeDir);
}
