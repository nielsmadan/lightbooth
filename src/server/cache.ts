export type CacheResult<T> =
  | { ok: true; value: T; loadedAt: number; staleError: unknown | null }
  | { ok: false; error: unknown; loadedAt: number };

export interface CacheOptions<T> {
  ttlMs: number;
  failureTtlMs: number;
  revalidateWaitMs: number;
  now: () => number;
  load: () => Promise<T>;
}

export interface CacheEntry<T> {
  get(): Promise<CacheResult<T>>;
  last(): T | null;
  invalidate(): void;
}

// A load queued behind another has no generation until it starts, and then serves the newest.
interface Load<T> {
  generation: number | null;
  result: Promise<CacheResult<T>>;
}

function settledWithin<T>(promise: Promise<T>, ms: number, fallback: T): Promise<T> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(fallback), ms);
    void promise.then((value) => {
      clearTimeout(timer);
      resolve(value);
    });
  });
}

export function refreshingCache<T>(options: CacheOptions<T>): CacheEntry<T> {
  let good: { value: T; loadedAt: number } | null = null;
  let failure: { error: unknown; at: number } | null = null;
  let validUntil = Number.NEGATIVE_INFINITY;
  let outdated = false;
  let generation = 0;
  let inflight: Load<T> | null = null;

  const current = (): CacheResult<T> | null => {
    if (good) return { ok: true, ...good, staleError: failure ? failure.error : null };
    return failure ? { ok: false, error: failure.error, loadedAt: failure.at } : null;
  };

  const reload = async (startedFor: number): Promise<CacheResult<T>> => {
    try {
      const value = await options.load();
      const at = options.now();
      good = { value, loadedAt: at };
      failure = null;
      if (startedFor === generation) {
        validUntil = at + options.ttlMs;
        outdated = false;
      }
      return { ok: true, ...good, staleError: null };
    } catch (error) {
      const at = options.now();
      failure = { error, at };
      if (startedFor === generation) {
        validUntil = at + options.failureTtlMs;
        outdated = false;
      }
      if (good) return { ok: true, ...good, staleError: error };
      return { ok: false, error, loadedAt: at };
    }
  };

  const refresh = (): Promise<CacheResult<T>> => {
    if (inflight && (inflight.generation ?? generation) === generation) return inflight.result;
    const load: Load<T> = {
      generation: inflight ? null : generation,
      result: (inflight?.result ?? Promise.resolve())
        .then(() => {
          load.generation ??= generation;
          return reload(load.generation);
        })
        .finally(() => {
          if (inflight === load) inflight = null;
        }),
    };
    inflight = load;
    return load.result;
  };

  const get = (): Promise<CacheResult<T>> => {
    const result = current();
    if (result && options.now() < validUntil) return Promise.resolve(result);
    const refreshed = refresh();
    if (result?.ok && !outdated) return settledWithin(refreshed, options.revalidateWaitMs, result);
    return refreshed;
  };

  const invalidate = (): void => {
    generation += 1;
    outdated = true;
    validUntil = Number.NEGATIVE_INFINITY;
  };

  return { get, last: () => good?.value ?? null, invalidate };
}

export interface VersionedCache<T> {
  get(key: string, version: number): Promise<CacheResult<T>>;
  retain(keys: readonly string[]): void;
}

export function versionedCache<T>(
  options: Omit<CacheOptions<T>, "load"> & {
    load: (key: string) => Promise<T>;
    observer?: (key: string) => (result: CacheResult<T>) => void;
  },
): VersionedCache<T> {
  const entries = new Map<
    string,
    { version: number; cache: CacheEntry<T>; observe: (result: CacheResult<T>) => void }
  >();

  const entryFor = (key: string, version: number) => {
    const existing = entries.get(key);
    if (existing) {
      if (existing.version !== version) existing.cache.invalidate();
      return { ...existing, version };
    }
    return {
      version,
      cache: refreshingCache({ ...options, load: () => options.load(key) }),
      observe: options.observer?.(key) ?? (() => {}),
    };
  };

  return {
    get: async (key, version) => {
      const entry = entryFor(key, version);
      entries.set(key, entry);
      const result = await entry.cache.get();
      entry.observe(result);
      return result;
    },
    retain: (keys) => {
      const keep = new Set(keys);
      for (const key of entries.keys()) if (!keep.has(key)) entries.delete(key);
    },
  };
}

export interface RecencySet {
  touch(key: string): void;
  has(key: string): boolean;
  keys(): string[];
}

export function recencySet(limit: number): RecencySet {
  const entries = new Set<string>();
  return {
    touch: (key) => {
      entries.delete(key);
      entries.add(key);
      const oldest = entries.values().next();
      if (entries.size > limit && !oldest.done) entries.delete(oldest.value);
    },
    has: (key) => entries.has(key),
    keys: () => [...entries],
  };
}
