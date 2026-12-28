import { z } from "zod";
import type { SourceName } from "../../shared/api";
import {
  commandErrorMessage,
  errorPayload,
  errorPayloadMessage,
  parseJson,
  SourceFailure,
  spawnErrorMessage,
} from "../errors";
import { replaceHome } from "../paths";
import { COMMAND_TIMEOUT_MS, type Runner } from "../run";

export interface SourceContext {
  executable: string;
  homeDir: string;
}

export interface Parsed<R> {
  records: R[];
  warnings: string[];
}

export interface Invocation<T extends { warnings: string[] }> {
  source: SourceName;
  args: readonly string[];
  stdin?: string;
  env?: Record<string, string | undefined>;
  timeoutMs?: number;
  okExitCodes?: readonly number[];
  codedErrors?: boolean;
  checkVersion?: (json: unknown) => void;
  parse: (json: unknown, exitCode: number) => T;
}

export function commandLabel(ctx: SourceContext, args: readonly string[]): string {
  return replaceHome([ctx.executable, ...args].join(" "), ctx.homeDir);
}

export const cliWarnings = z.array(z.string()).default([]);

export function withCliWarnings<R>(parsed: Parsed<R>, fromCli: string[]): Parsed<R> {
  return { records: parsed.records, warnings: [...fromCli, ...parsed.warnings] };
}

export function parseRecords<S extends z.ZodType>(
  source: SourceName,
  schema: S,
  items: readonly unknown[],
): Parsed<z.output<S>> {
  const results = items.map((item) => schema.safeParse(item));
  const records = results.flatMap((result) => (result.success ? [result.data] : []));
  const skipped = results.length - records.length;
  return { records, warnings: skipped > 0 ? [`${skipped} ${source} records skipped`] : [] };
}

export function parseEnvelope<S extends z.ZodType>(
  source: SourceName,
  schema: S,
  json: unknown,
  versionField: string | null,
): z.output<S> {
  const payloadMessage = errorPayloadMessage(json);
  if (payloadMessage !== null) throw new Error(payloadMessage);
  if (versionField !== null) {
    const version =
      typeof json === "object" && json !== null
        ? (json as Record<string, unknown>)[versionField]
        : undefined;
    if (version !== 1) {
      throw new Error(
        `unsupported ${source} ${versionField}: ${JSON.stringify(version) ?? "missing"}`,
      );
    }
  }
  const result = schema.safeParse(json);
  if (!result.success) {
    const issue = result.error.issues[0];
    const where = issue && issue.path.length > 0 ? ` at ${issue.path.join(".")}` : "";
    throw new Error(`unexpected ${source} output${where}: ${issue?.message ?? "invalid"}`);
  }
  return result.data;
}

export async function runInvocation<T extends { warnings: string[] }>(
  runner: Runner,
  ctx: SourceContext,
  invocation: Invocation<T>,
): Promise<T> {
  const { source, args } = invocation;
  const command = commandLabel(ctx, args);
  const fail = (message: string, exitCode: number | null = null, code: string | null = null) =>
    new SourceFailure(
      code === null ? { source, command, message } : { source, command, message, code },
      exitCode,
    );

  let result: Awaited<ReturnType<Runner>>;
  try {
    result = await runner({
      executable: ctx.executable,
      args: [...args],
      stdin: invocation.stdin,
      env: invocation.env,
      timeoutMs: invocation.timeoutMs ?? COMMAND_TIMEOUT_MS,
    });
  } catch (error) {
    throw fail(spawnErrorMessage(error, ctx.executable, ctx.homeDir));
  }

  const json = parseJson(result.stdout);
  if (json.ok && invocation.checkVersion) {
    try {
      invocation.checkVersion(json.value);
    } catch (error) {
      throw fail(error instanceof Error ? error.message : String(error), result.exitCode);
    }
  }
  const coded = invocation.codedErrors && json.ok ? errorPayload(json.value) : null;
  if (coded?.code) {
    const message = `${coded.code}: ${coded.message}`;
    throw fail(replaceHome(message, ctx.homeDir), result.exitCode, coded.code);
  }
  const exitOk = (invocation.okExitCodes ?? [0]).includes(result.exitCode);
  if (!exitOk) {
    throw fail(commandErrorMessage({ ...result, homeDir: ctx.homeDir }), result.exitCode);
  }
  if (!json.ok) {
    const hasStderr = result.stderr.trim().length > 0;
    throw fail(
      hasStderr
        ? commandErrorMessage({ ...result, homeDir: ctx.homeDir })
        : "output is not valid JSON",
    );
  }
  let parsed: T;
  try {
    parsed = invocation.parse(json.value, result.exitCode);
  } catch (error) {
    throw fail(replaceHome(error instanceof Error ? error.message : String(error), ctx.homeDir));
  }
  return {
    ...parsed,
    warnings: parsed.warnings.map((warning) => replaceHome(warning, ctx.homeDir)),
  };
}
