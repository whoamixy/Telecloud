"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { apiCached, type Page } from "@/services/api";
import { cache } from "@/lib/cache";

/**
 * Server-paginated list with IntersectionObserver-driven loading and
 * page-level stale-while-revalidate (spec §5.1):
 * - a cached page renders instantly (no skeleton on repeat visits);
 * - page 0 revalidates in the background (silent swap on change);
 * - deeper pages trust the cache within a session and are invalidated by
 *   `cache.clear()` whenever the library is mutated (revision bump).
 */
export function useInfinite<T>(buildUrl: (offset: number) => string | null, deps: unknown[], pageSize = 40) {
  const [items, setItems] = useState<T[]>([]);
  const [hasMore, setHasMore] = useState(true);
  const [loading, setLoading] = useState(false);
  const [total, setTotal] = useState<number | undefined>();
  const [error, setError] = useState<string | null>(null);
  const gen = useRef(0);
  const busy = useRef(false);
  const offset = useRef(0);
  const build = useRef(buildUrl);
  build.current = buildUrl;

  const loadMore = useCallback(async () => {
    if (busy.current) return;
    const url = build.current(offset.current);
    if (!url) {
      setItems([]);
      setHasMore(false);
      return;
    }
    busy.current = true;
    setLoading(true);
    const my = gen.current;
    const off = offset.current;
    const cached = cache.get<Page<T>>(url);

    const apply = (res: Page<T>, replace: boolean) => {
      setItems((prev) => (replace ? res.items : [...prev, ...res.items]));
      offset.current = (replace ? 0 : off) + res.items.length;
      setHasMore(res.hasMore);
      setTotal(res.total);
      setError(null);
    };

    // Instant paint from cache — the skeleton only ever shows on a true miss.
    if (cached) {
      apply(cached.data, off === 0);
      setLoading(false);
      if (off > 0) {
        // Deeper pages: trust the session cache (cleared on any mutation).
        busy.current = false;
        return;
      }
    }

    try {
      const r = await apiCached<Page<T>>(url, { ifNoneMatch: off === 0 ? (cached?.etag ?? null) : null });
      if (my !== gen.current) return;
      if (r.status === 200) {
        apply(r.data, off === 0);
        cache.set(url, r.data, r.etag);
      }
      // 304 → the cache we just painted from is already fresh.
    } catch (e) {
      if (my === gen.current) {
        setError((e as Error).message);
        if (!cached) setHasMore(false);
      }
    } finally {
      if (my === gen.current) {
        busy.current = false;
        setLoading(false);
      }
    }
  }, []);

  const reset = useCallback(() => {
    gen.current++;
    busy.current = false;
    offset.current = 0;
    setItems([]);
    setHasMore(true);
    setError(null);
    setTotal(undefined);
    void loadMore();
  }, [loadMore]);

  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(reset, deps);

  const sentinel = useCallback(
    (node: HTMLElement | null) => {
      if (!node) return;
      const io = new IntersectionObserver(
        (e) => {
          if (e[0].isIntersecting) void loadMore();
        },
        { rootMargin: "600px" },
      );
      io.observe(node);
      (node as HTMLElement & { _io?: IntersectionObserver })._io = io;
    },
    [loadMore],
  );

  return { items, setItems, hasMore, loading, total, error, sentinel, reload: reset, pageSize };
}
