"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { api, type Page } from "@/services/api";

/** Server-paginated list with IntersectionObserver-driven loading. */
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
    try {
      const res = await api<Page<T>>(url);
      if (my !== gen.current) return;
      setItems((prev) => (offset.current === 0 ? res.items : [...prev, ...res.items]));
      offset.current += res.items.length;
      setHasMore(res.hasMore);
      setTotal(res.total);
      setError(null);
    } catch (e) {
      if (my === gen.current) {
        setError((e as Error).message);
        setHasMore(false);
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
