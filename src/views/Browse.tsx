"use client";
import { useMemo } from "react";
import { Artwork, I, SectionTitle, SeeAll, SkeletonShelf, SkeletonList } from "@/components/ui";
import { useApp } from "@/components/app-context";
import type { Album, Artist, Page } from "@/services/api";
import { normalizeHomeData, type HomeData } from "@/lib/home-data";
import { useCachedFetch } from "@/hooks/useCachedFetch";

/**
 * Browse — the discovery hub (Apple Music "Browse" tab).
 * Purely presentational: reads the SAME endpoints Home/Library already use
 * (/api/home + /api/library/albums + /api/library/artists). No backend changes.
 */
export default function Browse() {
  const { open, browseLibrary, setTab, revision } = useApp();
  // Three cached GETs (E5): repeat opens paint instantly, then revalidate.
  const homeR = useCachedFetch<unknown>("/api/home", [revision]);
  const albumsR = useCachedFetch<Page<Album>>("/api/library/albums?limit=12", [revision]);
  const artistsR = useCachedFetch<Page<Artist>>("/api/library/artists?limit=10", [revision]);
  const home = useMemo<HomeData | null>(() => (homeR.data == null ? null : normalizeHomeData(homeR.data)), [homeR.data]);
  const albums = albumsR.data?.items ?? [];
  const artists = artistsR.data?.items ?? [];
  const error = (!home && homeR.error) || (!albumsR.data && albumsR.error) || (!artistsR.data && artistsR.error);

  if (error) {
    return (
      <div className="px-4 pt-[calc(env(safe-area-inset-top)+28px)]">
        <h1 className="t-title-lg text-[var(--ink)]">Browse</h1>
        <p className="mt-4 text-[14px] text-[var(--accent-ink)]">{error}</p>
        <button
          onClick={() => {
            homeR.reload();
            albumsR.reload();
            artistsR.reload();
          }}
          className="mt-5 rounded-full bg-[var(--accent-ink)] px-6 py-2.5 text-[14px] font-semibold text-white active:opacity-85"
        >
          Reload
        </button>
      </div>
    );
  }

  const loading = !home && homeR.loading;

  return (
    <div className="pb-6">
      <header className="flex items-start justify-between px-4 pt-[calc(env(safe-area-inset-top)+28px)]">
        <h1 className="t-title-lg text-[var(--ink)]">Browse</h1>
        <button onClick={() => setTab("settings")} aria-label="Settings" className="-mr-2.5 mt-1 grid h-11 w-11 shrink-0 place-items-center rounded-full text-[var(--ink)] active:bg-[var(--fill)]">
          <I.Gear width={24} height={24} />
        </button>
      </header>

      {/* Recently added (shelf) — full list lives in Library → Recently added */}
      <SectionTitle action={<SeeAll onClick={() => browseLibrary("recent")} />}>New in your library</SectionTitle>
      {loading ? (
        <SkeletonShelf count={3} />
      ) : (
        <div className="no-scrollbar flex gap-4 overflow-x-auto px-4 pb-1">
          {(home?.recentlyAdded ?? []).slice(0, 12).map((t) => (
            <button key={t.id} onClick={(e) => open({ kind: "album", album: t.album || t.title, artist: t.artist || "", coverTrackId: t.hasArtwork ? t.id : null }, e.currentTarget)} className="w-[140px] shrink-0 text-left transition-transform active:scale-[0.97]">
              <Artwork trackId={t.id} hasArt={t.hasArtwork} className="aspect-square w-full shadow-[var(--elev-1)]" rounded="rounded-[var(--r-card)]" />
              <div className="mt-2 truncate text-[14px] font-semibold text-[var(--ink)]">{t.album || t.title}</div>
              <div className="truncate text-[12.5px] text-[var(--mute)]">{t.artist || "Unknown artist"}</div>
            </button>
          ))}
        </div>
      )}

      {/* Featured albums — full grid lives in Library → Albums */}
      <SectionTitle action={<SeeAll onClick={() => browseLibrary("albums")} />}>Featured albums</SectionTitle>
      {loading ? (
        <SkeletonShelf count={3} />
      ) : (
        <div className="no-scrollbar flex gap-4 overflow-x-auto px-4 pb-1">
          {(home?.featuredAlbums ?? []).slice(0, 12).map((a) => (
            <button key={`${a.album}#${a.artist}`} onClick={(e) => open({ kind: "album", album: a.album, artist: a.artist, coverTrackId: a.coverTrackId }, e.currentTarget)} className="w-[140px] shrink-0 text-left transition-transform active:scale-[0.97]">
              <Artwork trackId={a.coverTrackId} hasArt className="aspect-square w-full shadow-[var(--elev-1)]" rounded="rounded-[var(--r-card)]" fallbackLabel={a.album} />
              <div className="mt-2 truncate text-[14px] font-semibold text-[var(--ink)]">{a.album}</div>
              <div className="truncate text-[12.5px] text-[var(--mute)]">{a.artist || "Unknown artist"}</div>
            </button>
          ))}
        </div>
      )}

      {/* Albums grid */}
      <SectionTitle action={<SeeAll onClick={() => browseLibrary("albums")} />}>Albums</SectionTitle>
      {loading ? (
        <div className="grid grid-cols-2 gap-x-4 gap-y-5 px-4">
          {Array.from({ length: 4 }, (_, i) => (
            <div key={i}>
              <div className="skeleton aspect-square w-full rounded-[var(--r-card)]" />
              <div className="skeleton mt-2.5 h-3.5 w-4/5 rounded-full" />
              <div className="skeleton mt-1.5 h-3 w-3/5 rounded-full" />
            </div>
          ))}
        </div>
      ) : albums.length === 0 ? (
        <p className="px-4 text-[13.5px] text-[var(--mute)]">No albums yet — forward music to your bot to fill your library.</p>
      ) : (
        <div className="grid grid-cols-2 gap-x-4 gap-y-5 px-4 md:grid-cols-3">
          {albums.map((a) => (
            <button key={`${a.album}#${a.artist}`} onClick={(e) => open({ kind: "album", album: a.album, artist: a.artist, coverTrackId: a.coverTrackId }, e.currentTarget)} className="list-enter text-left transition-transform active:scale-[0.97]">
              <Artwork trackId={a.coverTrackId} hasArt={!!a.coverTrackId} className="aspect-square w-full shadow-[var(--elev-1)]" rounded="rounded-[var(--r-card)]" fallbackLabel={a.album} />
              <div className="mt-2 truncate text-[14px] font-semibold leading-snug text-[var(--ink)]">{a.album}</div>
              <div className="truncate text-[12.5px] text-[var(--mute)]">{a.artist || "Unknown artist"}</div>
            </button>
          ))}
        </div>
      )}

      {/* Artists */}
      <SectionTitle action={<SeeAll onClick={() => browseLibrary("artists")} />}>Artists</SectionTitle>
      {loading ? (
        <SkeletonList rows={4} />
      ) : artists.length === 0 ? (
        <p className="px-4 text-[13.5px] text-[var(--mute)]">No artists yet.</p>
      ) : (
        <div>
          {artists.map((a) => (
            <button key={a.artist} onClick={() => open({ kind: "artist", artist: a.artist })} className="list-enter flex w-full items-center gap-3.5 px-4 py-[9px] text-left active:bg-[var(--fill)]">
              <Artwork trackId={a.coverTrackId} hasArt={!!a.coverTrackId} size={48} rounded="rounded-full" fallbackLabel={a.artist} />
              <span className="min-w-0 flex-1">
                <span className="block truncate t-body text-[var(--ink)]">{a.artist}</span>
                <span className="mt-0.5 block text-[12px] text-[var(--mute)]">
                  {a.albums} {a.albums === 1 ? "album" : "albums"} · {a.tracks} {a.tracks === 1 ? "track" : "tracks"}
                </span>
              </span>
              <I.Chevron className="text-[var(--mute)]" width={16} height={16} />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
