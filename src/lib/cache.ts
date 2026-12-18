/**
 * Stale-while-revalidate cache for API payloads (spec §5.1).
 *
 * Storage-backed (localStorage by default) so repeat visits render content
 * immediately from cache and revalidate in the background. Pure logic with an
 * injectable storage — fully unit-testable in Node.
 */
export type CacheEntry<T> = { t: number; etag: string | null; data: T };

export type StorageLike = {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
  key(index: number): string | null;
  readonly length: number;
};

const PREFIX = "pmc_cache_v1:";
const MAX_ENTRIES = 80;
const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000; // entries older than this are garbage

export type Cache = {
  get<T>(key: string): CacheEntry<T> | null;
  set<T>(key: string, data: T, etag?: string | null): void;
  clear(): void;
  remove(key: string): void;
  size(): number;
};

function memoryStorage(): StorageLike {
  const m = new Map<string, string>();
  return {
    getItem: (k) => m.get(k) ?? null,
    setItem: (k, v) => void m.set(k, v),
    removeItem: (k) => void m.delete(k),
    key: (i) => [...m.keys()][i] ?? null,
    get length() {
      return m.size;
    },
  };
}

function browserStorage(): StorageLike | null {
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.setItem("pmc_probe", "1");
      localStorage.removeItem("pmc_probe");
      return localStorage;
    }
  } catch {
    /* private mode / disabled */
  }
  return null;
}

export function createCache(storage: StorageLike): Cache {
  const full = (key: string) => PREFIX + key;
  return {
    get<T>(key: string): CacheEntry<T> | null {
      try {
        const raw = storage.getItem(full(key));
        if (!raw) return null;
        const e = JSON.parse(raw) as CacheEntry<T>;
        if (!e || typeof e.t !== "number" || Date.now() - e.t > MAX_AGE_MS) {
          storage.removeItem(full(key));
          return null;
        }
        return e;
      } catch {
        return null;
      }
    },
    set<T>(key: string, data: T, etag: string | null = null): void {
      try {
        storage.setItem(full(key), JSON.stringify({ t: Date.now(), etag, data } satisfies CacheEntry<T>));
        // Approximate LRU: when over capacity, drop the oldest entries.
        if (storage.length > MAX_ENTRIES) {
          const keys: { key: string; t: number }[] = [];
          for (let i = 0; i < storage.length; i++) {
            const k = storage.key(i);
            if (!k || !k.startsWith(PREFIX)) continue;
            try {
              const e = JSON.parse(storage.getItem(k) ?? "{}") as { t?: number };
              keys.push({ key: k, t: e.t ?? 0 });
            } catch {
              keys.push({ key: k, t: 0 });
            }
          }
          keys.sort((a, b) => a.t - b.t);
          for (const k of keys.slice(0, Math.max(0, keys.length - MAX_ENTRIES))) {
            storage.removeItem(k.key);
          }
        }
      } catch {
        /* quota — cache is an optimization, never fatal */
      }
    },
    remove(key: string): void {
      try {
        storage.removeItem(full(key));
      } catch {
        /* ignore */
      }
    },
    clear(): void {
      try {
        const doomed: string[] = [];
        for (let i = 0; i < storage.length; i++) {
          const k = storage.key(i);
          if (k && k.startsWith(PREFIX)) doomed.push(k);
        }
        for (const k of doomed) storage.removeItem(k);
      } catch {
        /* ignore */
      }
    },
    size(): number {
      let n = 0;
      try {
        for (let i = 0; i < storage.length; i++) {
          const k = storage.key(i);
          if (k && k.startsWith(PREFIX)) n++;
        }
      } catch {
        /* ignore */
      }
      return n;
    },
  };
}

/** App-wide cache: localStorage when available, in-memory fallback. */
export const cache: Cache = createCache(browserStorage() ?? memoryStorage());
