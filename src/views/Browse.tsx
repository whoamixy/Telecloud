"use client";
import { useEffect, useState } from "react";
import { Artwork, I, SectionTitle, SeeAll, SkeletonShelf, SkeletonList } from "@/components/ui";
import { useApp } from "@/components/app-context";
import { api, type Album, type Artist, type Page, type Track } from "@/services/api";

/**
 * Browse — the discovery hub (Apple Music "Browse" tab).
 * Purely presentational: reads the SAME endpoints Home/Library already use
 * (/api/home + /api/library/albums + /api/library/artists). No backend changes.
 */
type HomeData = {
  library: { totalTracks: number };
  continueTrack: Track | null;
  continuePosition: number;
  recentlyAdded: Track[];
  featuredAlbums: { album: string; artist: string; coverTrackId: string | null }[];
  quickPlay: Track[];
  recentlyPlayed: Track[];
};

export default function Browse() {
  const { open, browseLibrary, setTab } = useApp();
  const [home, setHome] = useState<HomeData | null>(null);
  const [albums, setAlbums] = useState<Album[]>([]);
  const [artists, setArtists] = useState<Artist[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    Promise.all([
      api<HomeData>("/api/home"),
      api<Page<Album>>("/api/library/albums?limit=12"),
      api<Page<Artist>>("/api/library/artists?limit=10"),
    ])
      .then(([h, al, ar]) => {
        if (!alive) return;
        setHome(h);
        setAlbums(al.items);
        setArtists(ar.items);
      })
      .catch((e) => alive && setError((e as Error).message));
    return () => {
      alive = false;
    };
  }, []);

  if (error) {
    return (
      <div className="px-5 pt-[calc(env(safe-area-inset-top)+28px)]">
        <h1 className="text-[34px] font-bold leading-none tracking-tight text-[var(--ink)]">Browse</h1>
        <p className="mt-4 text-[14px] text-[var(--accent)]">{error}</p>
      </div>
    );
  }

  const loading = !home;

  return (
    <div className="pb-6">
      <header className="flex items-start justify-between px-5 pt-[calc(env(safe-area-inset-top)+28px)]">
        <h1 className="text-[34px] font-bold leading-none tracking-tight text-[var(--ink)]">Browse</h1>
        <button onClick={() => setTab("settings")} aria-label="Settings" className="-mr-1 grid h-9 w-9 place-items-center rounded-full text-[var(--ink)] active:bg-[var(--fill)]">
          <I.Gear width={22} height={22} />
        </button>
      </header>

      {/* Recently added (shelf) — full list lives in Library → Recently added */}
      <SectionTitle action={<SeeAll onClick={() => browseLibrary("recent")} />}>New in your library</SectionTitle>
      {loading ? (
        <SkeletonShelf count={3} />
      ) : (
        <div className="no-scrollbar flex gap-4 overflow-x-auto px-5 pb-1">
          {home!.recentlyAdded.slice(0, 12).map((t) => (
            <button key={t.id} onClick={() => open({ kind: "album", album: t.album || t.title, artist: t.artist || "" })} className="w-[138px] shrink-0 text-left">
              <Artwork trackId={t.id} hasArt={t.hasArtwork} className="aspect-square w-full" rounded="rounded-[14px]" />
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
        <div className="no-scrollbar flex gap-4 overflow-x-auto px-5 pb-1">
          {home!.featuredAlbums.slice(0, 12).map((a) => (
            <button key={`${a.album}#${a.artist}`} onClick={() => open({ kind: "album", album: a.album, artist: a.artist })} className="w-[138px] shrink-0 text-left">
              <Artwork trackId={a.coverTrackId} hasArt className="aspect-square w-full" rounded="rounded-[14px]" />
              <div className="mt-2 truncate text-[14px] font-semibold text-[var(--ink)]">{a.album}</div>
              <div className="truncate text-[12.5px] text-[var(--mute)]">{a.artist || "Unknown artist"}</div>
            </button>
          ))}
        </div>
      )}

      {/* Albums grid */}
      <SectionTitle action={<SeeAll onClick={() => browseLibrary("albums")} />}>Albums</SectionTitle>
      {loading ? (
        <div className="grid grid-cols-2 gap-x-4 gap-y-5 px-5">
          {Array.from({ length: 4 }, (_, i) => (
            <div key={i}>
              <div className="skeleton aspect-square w-full rounded-[14px]" />
              <div className="skeleton mt-2.5 h-3.5 w-4/5 rounded-full" />
              <div className="skeleton mt-1.5 h-3 w-3/5 rounded-full" />
            </div>
          ))}
        </div>
      ) : albums.length === 0 ? (
        <p className="px-5 text-[13.5px] text-[var(--mute)]">No albums yet — forward music to your bot to fill your library.</p>
      ) : (
        <div className="grid grid-cols-2 gap-x-4 gap-y-5 px-5">
          {albums.map((a) => (
            <button key={`${a.album}#${a.artist}`} onClick={() => open({ kind: "album", album: a.album, artist: a.artist })} className="text-left">
              <Artwork trackId={a.coverTrackId} hasArt={!!a.coverTrackId} className="aspect-square w-full" rounded="rounded-[14px]" />
              <div className="mt-2 truncate text-[14px] font-semibold text-[var(--ink)]">{a.album}</div>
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
        <p className="px-5 text-[13.5px] text-[var(--mute)]">No artists yet.</p>
      ) : (
        <div>
          {artists.map((a) => (
            <button key={a.artist} onClick={() => open({ kind: "artist", artist: a.artist })} className="flex w-full items-center gap-3.5 px-5 py-[9px] text-left active:bg-[var(--fill)]">
              <Artwork trackId={a.coverTrackId} hasArt={!!a.coverTrackId} size={48} rounded="rounded-full" />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[15.5px] text-[var(--ink)]">{a.artist}</span>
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
