"use client";
import { useEffect, useMemo, useState } from "react";
import { Artwork, Empty, I, SeeAll, SectionTitle, Sheet, SkeletonList, SkeletonShelf } from "@/components/ui";
import { TrackList } from "@/components/TrackRow";
import { useApp } from "@/components/app-context";
import { usePlayer } from "@/player/PlayerProvider";
import { fmtTime } from "@/services/api";
import { normalizeHomeData, readQuickIds, stabilizeQuickPlay, totalTracksOf, writeQuickIds, type HomeData } from "@/lib/home-data";
import { useGreeting } from "@/lib/greeting";
import { useCachedFetch } from "@/hooks/useCachedFetch";

/**
 * Listen Now — Apple Music's front tab.
 * Personal/continue/recent content only; discovery shelves live in Browse.
 */
export default function Home() {
  const { open, setTab, openPlayer, openTrack, toast, browseLibrary, revision } = useApp();
  const greeting = useGreeting();
  const { playQueue } = usePlayer();
  const [showQuickAll, setShowQuickAll] = useState(false);
  // SWR (E5): cached payload renders instantly; revalidation swaps silently.
  const { data: raw, error: fetchError, loading: fetching, reload } = useCachedFetch<unknown>("/api/home", [revision]);

  // Normalize on arrival — missing/garbage stats degrade to safe defaults
  // instead of white-screening (never throws). Quick play keeps ONE order per
  // session even though the server randomises (E4).
  const d = useMemo<HomeData | null>(() => {
    if (raw == null) return null;
    const n = normalizeHomeData(raw);
    n.quickPlay = stabilizeQuickPlay(readQuickIds(), n.quickPlay);
    return n;
  }, [raw]);
  useEffect(() => {
    if (d) writeQuickIds(d.quickPlay.map((t) => t.id));
  }, [d]);

  const error = d ? null : fetchError; // stale data stays up if revalidation fails
  if (error) {
    return (
      <div className="px-5 pt-[calc(env(safe-area-inset-top)+28px)]">
        <h1 className="text-[34px] font-bold leading-none tracking-tight text-[var(--ink)]">Listen Now</h1>
        <p className="mt-4 text-[14px] text-[var(--accent)]">{error}</p>
        <button onClick={reload} className="mt-5 rounded-full bg-[var(--accent)] px-6 py-2.5 text-[14px] font-semibold text-white active:opacity-85">
          Reload
        </button>
      </div>
    );
  }

  const quickPlayAll = () => {
    if (!d?.quickPlay.length) return;
    playQueue(d.quickPlay, 0, { shuffle: false });
    openPlayer();
    toast(`Playing ${d.quickPlay.length} songs`);
  };
  const shuffleAll = () => {
    if (!d) return;
    const pool = [...d.quickPlay, ...d.recentlyPlayed];
    if (!pool.length) return;
    playQueue(pool, Math.floor(Math.random() * pool.length), { shuffle: true });
    openPlayer();
    toast("Shuffling your library");
  };

  const loading = !d && fetching;
  const total = totalTracksOf(d);
  const cont = d?.continueListening ?? null;
  const empty = Boolean(d) && total === 0 && !cont;

  return (
    <div className="pb-6">
      <header className="flex items-start justify-between px-5 pt-[calc(env(safe-area-inset-top)+28px)]">
        <div>
          <div className="text-[13px] font-semibold uppercase tracking-[0.06em] text-[var(--accent)]">{greeting}</div>
          <h1 className="mt-1 text-[34px] font-bold leading-none tracking-tight text-[var(--ink)]">Listen Now</h1>
          <div className="mt-2 text-[13.5px] text-[var(--mute)]">{loading ? "…" : `${total} songs in your cloud library`}</div>
        </div>
        <button onClick={() => setTab("settings")} aria-label="Settings" className="-mr-2.5 mt-1 grid h-11 w-11 shrink-0 place-items-center rounded-full text-[var(--ink)] active:bg-[var(--fill)]">
          <I.Gear width={24} height={24} />
        </button>
      </header>

      {loading && (
        <>
          <div className="mt-5 px-5">
            <div className="skeleton h-[148px] w-full rounded-[18px]" />
          </div>
          <SectionTitle>Quick play</SectionTitle>
          <SkeletonShelf count={3} />
          <SectionTitle>Recently played</SectionTitle>
          <SkeletonList rows={4} />
        </>
      )}

      {empty && <Empty title="Your library is empty">Forward music files to your bot — they will show up here.</Empty>}

      {cont?.track && (
        <button
          onClick={() => {
            playQueue([cont.track], 0, { seek: cont.positionSec });
            openPlayer();
          }}
          className="mt-5 flex w-[calc(100%-2.5rem)] items-center gap-4 rounded-[18px] bg-[var(--fill)] p-3.5 text-left active:opacity-80"
        >
          <Artwork trackId={cont.track.id} hasArt={cont.track.hasArtwork} size={64} rounded="rounded-[12px]" />
          <span className="min-w-0 flex-1">
            <span className="block text-[11.5px] font-semibold uppercase tracking-wider text-[var(--accent)]">Continue listening</span>
            <span className="mt-1 block truncate text-[16.5px] font-semibold text-[var(--ink)]">{cont.track.title}</span>
            <span className="mt-0.5 block truncate text-[13px] text-[var(--mute)]">
              {cont.track.artist} · {fmtTime(cont.positionSec)}
            </span>
          </span>
          <span className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-[var(--accent)] text-white">
            <I.Play width={18} height={18} />
          </span>
        </button>
      )}

      {/* Quick play */}
      {d && d.quickPlay.length > 0 && (
        <>
          <SectionTitle action={<SeeAll onClick={() => setShowQuickAll(true)} />}>Quick play</SectionTitle>
          <div className="no-scrollbar flex gap-4 overflow-x-auto px-5 pb-1">
            {d.quickPlay.slice(0, 8).map((t) => (
              <button key={t.id} onClick={() => openTrack(t)} className="w-[138px] shrink-0 text-left">
                <Artwork trackId={t.id} hasArt={t.hasArtwork} className="aspect-square w-full" rounded="rounded-[14px]" />
                <div className="mt-2 truncate text-[14px] font-semibold text-[var(--ink)]">{t.title}</div>
                <div className="truncate text-[12.5px] text-[var(--mute)]">{t.artist || "Unknown artist"}</div>
              </button>
            ))}
          </div>
          <div className="mt-3 flex gap-2 px-5">
            <button onClick={quickPlayAll} className="flex flex-1 items-center justify-center gap-2 rounded-full bg-[var(--accent)] py-3 text-[14.5px] font-semibold text-white active:opacity-85">
              <I.Play width={16} height={16} /> Quick play
            </button>
            <button onClick={shuffleAll} className="flex flex-1 items-center justify-center gap-2 rounded-full py-3 text-[14.5px] font-semibold text-[var(--accent)] ring-1 ring-[var(--accent)]/40 active:bg-[var(--fill)]">
              <I.Shuffle width={16} height={16} /> Shuffle
            </button>
          </div>
        </>
      )}

      {/* Recently played — full list in Library → Recently played */}
      {d && d.recentlyPlayed.length > 0 && (
        <>
          <SectionTitle action={<SeeAll onClick={() => browseLibrary("played")} />}>Recently played</SectionTitle>
          <TrackList tracks={d.recentlyPlayed.slice(0, 6)} />
        </>
      )}

      {d && !cont && d.quickPlay.length === 0 && d.recentlyPlayed.length === 0 && total > 0 && (
        <Empty title="Nothing played yet">Start from Browse or Library — your listening history will collect here.</Empty>
      )}

      {/* Quick play "See All" — full client-side list of the quick-pick set */}
      <Sheet open={showQuickAll} onClose={() => setShowQuickAll(false)} title="Quick play" tall>
        {d && <TrackList tracks={d.quickPlay} />}
      </Sheet>
    </div>
  );
}
