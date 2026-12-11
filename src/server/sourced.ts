import type { Sourced, SourceError, SourceName } from "../shared/api";
import type { CacheResult } from "./cache";
import { SourceFailure } from "./errors";

export interface Feed {
  source: SourceName;
  command: string;
  label?: string;
}

export type Fetched<T> = CacheResult<T> & { feed: Feed };

type OkFetched<T> = Extract<CacheResult<T>, { ok: true }> & { feed: Feed };

export interface WithWarnings {
  warnings: string[];
}

type Inputs = Record<string, WithWarnings>;

type Fetches<T extends Inputs> = { [K in keyof T]: Fetched<T[K]> };

type OkFetches<T extends Inputs> = { [K in keyof T]: OkFetched<T[K]> };

export const iso = (ms: number): string => new Date(ms).toISOString();

export function valueOrNull<T>(fetched: Fetched<T>): T | null {
  return fetched.ok ? fetched.value : null;
}

export function toSourceError(error: unknown, feed: Feed): SourceError {
  if (error instanceof SourceFailure) return error.toSourceError();
  return {
    source: feed.source,
    command: feed.command,
    message: error instanceof Error ? error.message : String(error),
  };
}

export function failedPart(error: SourceError, at: number, warnings: string[]): Sourced<never> {
  return { ok: false, error, fetchedAt: iso(at), warnings: [...new Set(warnings)] };
}

type Failed = Extract<Fetched<WithWarnings>, { ok: false }>;

const entries = (fetches: Record<string, Fetched<WithWarnings>>): Fetched<WithWarnings>[] =>
  Object.values(fetches);

const isFailed = (fetched: Fetched<WithWarnings>): fetched is Failed => !fetched.ok;

const nameOf = (feed: Feed): string => feed.label ?? feed.source;

function optionalWarnings(fetched: Fetched<WithWarnings>): string[] {
  if (!fetched.ok) {
    const message = toSourceError(fetched.error, fetched.feed).message;
    return [`${nameOf(fetched.feed)} unavailable: ${message}`];
  }
  if (fetched.staleError === null) return fetched.value.warnings;
  const message = toSourceError(fetched.staleError, fetched.feed).message;
  return [`${nameOf(fetched.feed)} stale: ${message}`, ...fetched.value.warnings];
}

export function sourced<R extends Inputs, O extends Inputs, D>(
  sources: { required: Fetches<R>; optional: Fetches<O> },
  build: (required: OkFetches<R>, optional: Fetches<O>) => D,
): Sourced<D> {
  const { required, optional } = sources;
  const requiredWarnings = entries(required).flatMap((f) => (f.ok ? f.value.warnings : []));
  const failure = entries(required).find(isFailed);
  if (failure) {
    return failedPart(
      toSourceError(failure.error, failure.feed),
      failure.loadedAt,
      requiredWarnings,
    );
  }
  const ok = required as OkFetches<R>;
  const goods = Object.values<OkFetched<WithWarnings>>(ok);
  const stale = goods.find((g) => g.staleError !== null);
  return {
    ok: true,
    data: build(ok, optional),
    fetchedAt: iso(Math.min(...goods.map((g) => g.loadedAt))),
    warnings: [...new Set([...requiredWarnings, ...entries(optional).flatMap(optionalWarnings)])],
    stale: stale ? toSourceError(stale.staleError, stale.feed) : null,
  };
}
