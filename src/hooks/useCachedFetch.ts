"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { apiCached } from "@/services/api";
import { cache } from "@/lib/cache";

/**
 * Stale-while-revalidate GET (spec §5.1):
 * - cache hit → data immediately (no skeleton), background revalidation,
 *   silent swap on change (the component never unmounts, so no state/scroll reset);
 * - cache miss → skeleton until the first response (first-ever load only);
 * - 8 s network budget + retry live in `api()`; failures keep stale data and
 *   only surface an error when there is nothing to show.
 */
export function useCachedFetch<T>(url: string | null, deps: unknown[] = []) {
  const [data, setData] = useState<T | null>(() => (url ? cache.get<T>(url)?.data ?? null : null));
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState<boolean>(() => {
    const c = url ? cache.get<T>(url) : null;
    return !!url && c === null;
  });
  const [reloadKey, setReloadKey] = useState(0);
  const prevUrl = useRef<string | null>(url);
  const hadData = data !== null; // snapshot for this effect run (closure, not a ref)

  useEffect(() => {
    if (!url) return;
    let alive = true;
    const sameUrl = prevUrl.current === url;
    prevUrl.current = url;
    const cached = cache.get<T>(url);
    const had = hadData;
    void (async () => {
      await Promise.resolve(); // hop: state updates below must be async-reachable
      if (!alive) return;
      if (cached) setData(cached.data);
      else if (!sameUrl) setData(null); // different resource → don't show stale bytes
      setLoading(!cached && !had); // skeleton only when there is nothing to show
      try {
        const r = await apiCached<T>(url, { ifNoneMatch: cached?.etag ?? null });
        if (!alive) return;
        if (r.status === 200) {
          setData(r.data);
          cache.set(url, r.data, r.etag);
        }
        setError(null);
      } catch (e) {
        // Keep stale data on failure; only a cold load shows the error state.
        if (alive && !had && !cached) setError((e as Error).message);
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [url, reloadKey, ...deps]);

  const reload = useCallback(() => setReloadKey((k) => k + 1), []);
  return { data, error, loading, reload };
}
