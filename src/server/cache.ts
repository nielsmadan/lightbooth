export type CacheResult<T> =
  | { ok: true; value: T; loadedAt: number; staleError: unknown | null }
  | { ok: false; error: unknown; loadedAt: number };

export function refreshingCache<T>(options: {
  ttlMs: number;
  failureTtlMs: number;
  now: () => number;
  load: () => Promise<T>;
}): () => Promise<CacheResult<T>> {
  let good: { value: T; loadedAt: number } | null = null;
  let failure: { error: unknown; at: number } | null = null;
  let inflight: Promise<CacheResult<T>> | null = null;

  const current = (): CacheResult<T> | null => {
    if (failure) {
      if (good) return { ok: true, ...good, staleError: failure.error };
      return { ok: false, error: failure.error, loadedAt: failure.at };
    }
    return good ? { ok: true, ...good, staleError: null } : null;
  };

  const reload = async (): Promise<CacheResult<T>> => {
    try {
      const value = await Promise.resolve().then(options.load);
      good = { value, loadedAt: options.now() };
      failure = null;
      return { ok: true, ...good, staleError: null };
    } catch (error) {
      failure = { error, at: options.now() };
      if (good) return { ok: true, ...good, staleError: error };
      return { ok: false, error, loadedAt: failure.at };
    }
  };

  return () => {
    const t = options.now();
    const result = current();
    if (failure && t - failure.at < options.failureTtlMs && result) return Promise.resolve(result);
    if (!failure && good && t - good.loadedAt < options.ttlMs && result) {
      return Promise.resolve(result);
    }
    if (!inflight) {
      inflight = reload().finally(() => {
        inflight = null;
      });
    }
    return inflight;
  };
}
