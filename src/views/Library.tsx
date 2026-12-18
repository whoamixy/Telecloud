"use client";
import { useState } from "react";
import { Artwork, Empty, I, Pill, SkeletonList, Spinner } from "@/components/ui";
import { TrackList } from "@/components/TrackRow";
import { useApp, type LibraryMode } from "@/components/app-context";
import { useInfinite } from "@/hooks/useInfinite";
import type { Album, Artist, Track } from "@/services/api";
import Playlists from "@/views/Playlists";

/** Header gear — Settings opens from here (Apple-style account button). */
function SettingsButton() {
  const { setTab } = useApp();
  return (
    <button onClick={() => setTab("settings")} aria-label="Settings" className="-mr-2.5 mt-1 grid h-11 w-11 shrink-0 place-items-center rounded-full text-[var(--ink)] active:bg-[var(--fill)]">
      <I.Gear width={24} height={24} />
    </button>
  );
}

type Mode = LibraryMode;
const MODES: { id: Mode; label: string }[] = [
  { id: "songs", label: "Songs" },
  { id: "albums", label: "Albums" },
  { id: "artists", label: "Artists" },
  { id: "recent", label: "Recently added" },
  { id: "played", label: "Recently played" },
  { id: "favorites", label: "Favorites" },
  { id: "playlists", label: "Playlists" },
];

type Lang = "all" | "bn" | "en" | "hi";
const LANGS: { id: Lang; label: string }[] = [
  { id: "all", label: "All" },
  { id: "bn", label: "বাংলা" },
  { id: "en", label: "English" },
  { id: "hi", label: "हिन्दी" },
];

function Songs({ mode }: { mode: "songs" | "recent" | "played" | "favorites" }) {
  const { revision } = useApp();
  const [lang, setLang] = useState<Lang>("all");
  // Language sections apply to the main Songs list only — every other mode
  // (albums/artists/recent/played/favorites) keeps its existing behavior.
  const activeLang: Lang = mode === "songs" ? lang : "all";
  const q = {
    songs: "/api/library?sort=title",
    recent: "/api/library/recent?kind=added",
    played: "/api/library/recent?kind=played",
    favorites: "/api/library?filter=favorites&sort=title",
  }[mode];
  const langQ = activeLang !== "all" ? `&lang=${activeLang}` : "";
  const { items, hasMore, loading, sentinel, error, reload, total } = useInfinite<Track>(
    (o) => `${q}${q.includes("?") ? "&" : "?"}offset=${o}&limit=40${langQ}`,
    [mode, revision, activeLang],
  );
  if (!items.length && loading) {
    return (
      <>
        {mode === "songs" && <LangChips lang={lang} setLang={setLang} />}
        <SkeletonList rows={7} />
      </>
    );
  }
  if (!items.length && !loading) {
    const emptyTitle =
      activeLang !== "all"
        ? `No ${LANGS.find((l) => l.id === activeLang)?.label} songs yet`
        : mode === "favorites"
          ? "No favorites yet"
          : mode === "played"
            ? "Nothing played yet"
            : "No songs yet";
    return (
      <>
        {mode === "songs" && <LangChips lang={lang} setLang={setLang} />}
        <Empty title={emptyTitle}>
          {error ?? (mode === "favorites" ? "Tap the heart in the player to keep a track here." : "Forward music to your bot to fill your library.")}
        </Empty>
      </>
    );
  }
  return (
    <>
      {mode === "songs" && <LangChips lang={lang} setLang={setLang} />}
      {total != null && <div className="px-4 pb-2 text-[12.5px] text-[var(--mute)]">{total.toLocaleString()} {total === 1 ? "track" : "tracks"}</div>}
      <TrackList tracks={items} />
      {error && (
        <div className="flex items-center justify-center gap-3 px-4 py-4 text-[13px] text-[var(--mute)]">
          <span>Couldn’t load more.</span>
          <button onClick={reload} className="rounded-full bg-[var(--fill)] px-4 py-1.5 text-[12.5px] font-semibold text-[var(--ink)] active:bg-[var(--fill-strong)]">
            Retry
          </button>
        </div>
      )}
      {hasMore && !error && <div ref={sentinel}>{loading && <Spinner />}</div>}
    </>
  );
}

function LangChips({ lang, setLang }: { lang: Lang; setLang: (l: Lang) => void }) {
  return (
    <div className="no-scrollbar flex gap-2 overflow-x-auto px-4 pb-2.5">
      {LANGS.map((l) => (
        <Pill key={l.id} active={lang === l.id} onClick={() => setLang(l.id)} lang={l.id === "bn" ? "bn" : l.id === "hi" ? "hi" : undefined}>
          {l.label}
        </Pill>
      ))}
    </div>
  );
}

function Albums() {
  const { open } = useApp();
  const { items, hasMore, loading, sentinel } = useInfinite<Album>((o) => `/api/library/albums?offset=${o}&limit=30`, []);
  if (!items.length && loading)
    return (
      <div className="grid grid-cols-2 gap-x-4 gap-y-6 px-4">
        {Array.from({ length: 4 }, (_, i) => (
          <div key={i}>
            <div className="skeleton aspect-square w-full rounded-[var(--r-card)]" />
            <div className="skeleton mt-2.5 h-3.5 w-4/5 rounded-full" />
            <div className="skeleton mt-1.5 h-3 w-3/5 rounded-full" />
          </div>
        ))}
      </div>
    );
  if (!items.length && !loading) return <Empty title="No albums yet">Albums appear as music is added.</Empty>;
  return (
    <>
      <div className="grid grid-cols-2 gap-x-4 gap-y-6 px-4 md:grid-cols-3">
        {items.map((a) => (
          <button key={`${a.album}|${a.artist}`} onClick={(e) => open({ kind: "album", album: a.album, artist: a.artist, coverTrackId: a.coverTrackId }, e.currentTarget)} className="list-enter text-left transition-transform active:scale-[0.97]">
            <Artwork trackId={a.coverTrackId} hasArt={!!a.coverTrackId} className="aspect-square w-full shadow-[var(--elev-1)]" rounded="rounded-[var(--r-card)]" fallbackLabel={a.album} />
            <div className="mt-2 truncate text-[15px] font-semibold leading-snug text-[var(--ink)]">{a.album}</div>
            <div className="truncate text-[12.5px] text-[var(--mute)]">{a.artist} · {a.tracks} {a.tracks === 1 ? "track" : "tracks"}</div>
            {!a.coverTrackId && (
              <span aria-hidden className="mt-0.5 block truncate text-[11px] font-medium text-[var(--mute)]">Add cover</span>
            )}
          </button>
        ))}
      </div>
      {hasMore && <div ref={sentinel}>{loading && <Spinner />}</div>}
    </>
  );
}

function Artists() {
  const { open } = useApp();
  const { items, hasMore, loading, sentinel } = useInfinite<Artist>((o) => `/api/library/artists?offset=${o}&limit=40`, []);
  if (!items.length && loading) return <SkeletonList rows={6} />;
  if (!items.length && !loading) return <Empty title="No artists yet" />;
  return (
    <>
      {items.map((a) => (
        <button key={a.artist} onClick={() => open({ kind: "artist", artist: a.artist })} className="list-enter flex w-full items-center gap-4 px-4 py-2 text-left active:opacity-70">
          <Artwork trackId={a.coverTrackId} hasArt={!!a.coverTrackId} size={52} rounded="rounded-full" fallbackLabel={a.artist} />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[16px] text-[var(--ink)]">{a.artist}</span>
            <span className="text-[12.5px] text-[var(--mute)]">{a.albums} {a.albums === 1 ? "album" : "albums"} · {a.tracks} {a.tracks === 1 ? "track" : "tracks"}</span>
          </span>
        </button>
      ))}
      {hasMore && <div ref={sentinel}>{loading && <Spinner />}</div>}
    </>
  );
}

export default function Library({ initialMode, onModeChange }: { initialMode?: LibraryMode; onModeChange?: (m: LibraryMode) => void }) {
  const [mode, setModeRaw] = useState<Mode>(initialMode ?? "songs");
  // Keep-alive: the pane stays mounted, so follow prop changes (deep-links from
  // Browse/Listen Now) without remounting — React's recommended render-phase adjust.
  const [prevInitial, setPrevInitial] = useState(initialMode);
  if (initialMode !== prevInitial) {
    setPrevInitial(initialMode);
    if (initialMode && initialMode !== mode) setModeRaw(initialMode);
  }
  const setMode = (m: Mode) => {
    setModeRaw(m);
    onModeChange?.(m);
  };
  return (
    <div className="pb-6">
      <header className="flex items-start justify-between px-4 pt-[calc(env(safe-area-inset-top)+28px)]">
        <h1 className="t-title-lg text-[var(--ink)]">Library</h1>
        <SettingsButton />
      </header>
      <div className="no-scrollbar sticky top-0 z-20 mt-4 flex gap-2 overflow-x-auto bg-[var(--bg)]/90 px-4 py-2.5 backdrop-blur-md">
        {MODES.map((m) => (
          <Pill key={m.id} active={mode === m.id} onClick={() => setMode(m.id)}>
            {m.label}
          </Pill>
        ))}
      </div>
      <div className="pt-2">
        {mode === "playlists" ? <Playlists embedded /> : mode === "albums" ? <Albums /> : mode === "artists" ? <Artists /> : <Songs mode={mode} />}
      </div>
    </div>
  );
}
