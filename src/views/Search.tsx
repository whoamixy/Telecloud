"use client";
import { useEffect, useState } from "react";
import { Empty, I, SkeletonList, Spinner } from "@/components/ui";
import { TrackList } from "@/components/TrackRow";
import { useInfinite } from "@/hooks/useInfinite";
import type { Track } from "@/services/api";

export default function Search() {
  const [q, setQ] = useState("");
  const [term, setTerm] = useState("");
  const [recent, setRecent] = useState<string[]>([]);

  useEffect(() => {
    try {
      setRecent(JSON.parse(localStorage.getItem("pmc_recent_search") || "[]"));
    } catch {
      /* ignore */
    }
  }, []);

  useEffect(() => {
    const t = setTimeout(() => setTerm(q.trim()), 250);
    return () => clearTimeout(t);
  }, [q]);

  useEffect(() => {
    if (term.length < 2) return;
    const t = setTimeout(() => {
      setRecent((r) => {
        const n = [term, ...r.filter((x) => x !== term)].slice(0, 8);
        try {
          localStorage.setItem("pmc_recent_search", JSON.stringify(n));
        } catch {
          /* ignore */
        }
        return n;
      });
    }, 1200);
    return () => clearTimeout(t);
  }, [term]);

  const { items, hasMore, loading, sentinel, total } = useInfinite<Track>((o) => (term ? `/api/search?q=${encodeURIComponent(term)}&offset=${o}&limit=30` : null), [term]);

  return (
    <div className="pb-6">
      <header className="px-5 pt-[calc(env(safe-area-inset-top)+28px)]">
        <h1 className="text-[34px] font-bold leading-none tracking-tight text-[var(--ink)]">Search</h1>
        <div className="relative mt-5">
          <I.Search width={18} height={18} className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-[var(--mute)]" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            type="search"
            enterKeyHint="search"
            autoCapitalize="none"
            autoCorrect="off"
            placeholder="Title, artist, album or filename"
            className="h-12 w-full rounded-[14px] bg-[var(--fill)] pl-11 pr-4 text-[16px] text-[var(--ink)] outline-none ring-1 ring-[var(--sep)] placeholder:text-[var(--mute)] focus:ring-[var(--accent)]"
          />
        </div>
      </header>
      <div className="mt-4">
        {!term ? (
          recent.length > 0 ? (
            <div className="px-5">
              <div className="mb-2 text-[12px] uppercase tracking-[0.2em] text-[var(--mute)]">Recent searches</div>
              {recent.map((r) => (
                <button key={r} onClick={() => setQ(r)} className="block w-full border-b border-[var(--sep)] py-3 text-left text-[15px] text-[var(--ink)] last:border-b-0">
                  {r}
                </button>
              ))}
            </div>
          ) : (
            <Empty title="Find anything">Partial matches work — try “hot”, an artist or part of a filename.</Empty>
          )
        ) : items.length === 0 && loading ? (
          <SkeletonList rows={5} />
        ) : items.length === 0 && !loading ? (
          <Empty title="No matches">Nothing in your library matches “{term}”.</Empty>
        ) : (
          <>
            {total != null && <div className="px-5 pb-2 text-[12.5px] text-[var(--mute)]">{total} {total === 1 ? "result" : "results"}</div>}
            <TrackList tracks={items} />
            {(hasMore || loading) && <div ref={sentinel}><Spinner /></div>}
          </>
        )}
      </div>
    </div>
  );
}
