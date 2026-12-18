"use client";
import { Reorder, useDragControls } from "framer-motion";
import { useEffect, useRef, useState } from "react";
import { Artwork, Empty, I, Spinner } from "@/components/ui";
import { PlayShuffleBar, TrackList, TrackRow } from "@/components/TrackRow";
import { useApp, type Detail } from "@/components/app-context";
import { useInfinite } from "@/hooks/useInfinite";
import { usePlayer } from "@/player/PlayerProvider";
import { api, fmtTime, type Track } from "@/services/api";
import { useArtAccent } from "@/hooks/useArtAccent";

function Header({
  title,
  subtitle,
  cover,
  right,
  hero,
}: {
  title: string;
  subtitle?: React.ReactNode;
  cover?: { id: string; hasArtwork: boolean } | null;
  right?: React.ReactNode;
  /** Hero layout (album page, PR 1b §5.2): 240px cover, gradient from the
   *  cover's dominant colour, collapses to a compact bar on scroll. */
  hero?: boolean;
}) {
  const { back } = useApp();
  const [collapsed, setCollapsed] = useState(false);
  const accent = useArtAccent(cover?.id ?? null, Boolean(cover?.hasArtwork));

  // Collapse past 240px of scroll (rAF-throttled, same pattern as App).
  useEffect(() => {
    let raf = 0;
    const onScroll = () => {
      if (raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        setCollapsed(window.scrollY > 240);
      });
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    onScroll();
    return () => {
      window.removeEventListener("scroll", onScroll);
      if (raf) cancelAnimationFrame(raf);
    };
  }, []);

  const coverEl =
    cover === undefined ? null : cover === null ? (
      <Artwork trackId={null} hasArt={false} size={hero ? 240 : 124} rounded="rounded-[var(--r-card)]" />
    ) : (
      <Artwork
        trackId={cover.id}
        hasArt={cover.hasArtwork}
        size={hero ? 240 : 124}
        rounded="rounded-[var(--r-card)]"
        vtName={hero ? "album-cover" : undefined}
        className={hero ? "shadow-[var(--elev-3)]" : undefined}
      />
    );

  return (
    <header className="relative">
      {/* Compact bar — fades in once the hero header scrolls away. */}
      {hero && (
        <div
          aria-hidden={!collapsed}
          className={`fixed inset-x-0 top-0 z-20 mx-auto max-w-xl border-b border-[var(--sep)] bg-[var(--bg)]/92 backdrop-blur-md transition-[opacity,transform] duration-200 ${collapsed ? "translate-y-0 opacity-100" : "pointer-events-none -translate-y-2 opacity-0"}`}
          style={{ paddingTop: "env(safe-area-inset-top)" }}
        >
          <div className="flex h-11 items-center gap-2 px-4">
            <button
              onClick={back}
              tabIndex={collapsed ? 0 : -1}
              aria-label="Back"
              className="-ml-2 grid h-11 w-11 place-items-center text-[var(--accent-ink)]"
            >
              <I.Back width={22} height={22} />
            </button>
            <span className="truncate text-[15px] font-semibold tracking-tight text-[var(--ink)]">{title}</span>
          </div>
        </div>
      )}

      <div
        className="px-4 pt-[calc(env(safe-area-inset-top)+12px)]"
        style={
          hero && accent
            ? { background: `linear-gradient(180deg, color-mix(in srgb, ${accent} 34%, var(--bg)) 0%, var(--bg) 100%)` }
            : undefined
        }
      >
        <div className="flex items-center justify-between">
          <button onClick={back} className="-ml-2 flex items-center gap-0.5 py-2 pr-3 text-[14px] font-medium text-[var(--accent-ink)]">
            <I.Back width={20} height={20} /> Back
          </button>
          {right}
        </div>
        {hero ? (
          <div className="mt-4 flex flex-col items-start gap-4 pb-2">
            {coverEl}
            <div className="min-w-0">
              <h1 className="t-title-lg text-[var(--ink)]">{title}</h1>
              {subtitle && <p className="mt-1.5 text-[13.5px] leading-snug text-[var(--mute)]">{subtitle}</p>}
            </div>
          </div>
        ) : (
          <div className="mt-3 flex items-end gap-5">
            {coverEl}
            <div className="min-w-0 pb-1">
              <h1 className="t-title-lg text-[var(--ink)]">{title}</h1>
              {subtitle && <p className="mt-1 text-[13.5px] text-[var(--mute)]">{subtitle}</p>}
            </div>
          </div>
        )}
        <div className="h-5" />
      </div>
    </header>
  );
}

function AlbumOrArtist({ d }: { d: Extract<Detail, { kind: "album" | "artist" }> }) {
  const url = d.kind === "album" ? `/api/library?album=${encodeURIComponent(d.album)}&artist=${encodeURIComponent(d.artist)}` : `/api/library?artist=${encodeURIComponent(d.artist)}&sort=artist`;
  const { items, hasMore, loading, sentinel, total } = useInfinite<Track>((o) => `${url}&offset=${o}&limit=60`, [url], 60);
  const dur = items.reduce((a, t) => a + t.durationSec, 0);
  const year = items.find((t) => t.year)?.year;

  // Cover: caller-known coverTrackId renders instantly (shared-element morph
  // target), otherwise first track with artwork — same as before.
  const cover: { id: string; hasArtwork: boolean } | null =
    d.kind === "album" && d.coverTrackId
      ? { id: d.coverTrackId, hasArtwork: true }
      : (items.find((t) => t.hasArtwork) ?? items[0] ?? null);

  // "Artist · Year · N songs · duration · বাংলা" (language word when known).
  const langCode = items.find((t) => t.language && t.language !== "unknown")?.language;
  const langLabel = langCode === "bn" ? "বাংলা" : langCode === "hi" ? "हिन्दी" : langCode === "en" ? "English" : null;
  const subtitle =
    d.kind === "album" ? (
      <>
        {d.artist}
        {year ? ` · ${year}` : ""} · {total ?? "…"} songs · {fmtTime(dur)}
        {langLabel && (
          <>
            {" · "}
            <span lang={langCode === "bn" || langCode === "hi" ? langCode : undefined}>{langLabel}</span>
          </>
        )}
      </>
    ) : (
      `${total ?? "…"} tracks`
    );

  return (
    <>
      <Header
        title={d.kind === "album" ? d.album : d.artist}
        subtitle={subtitle}
        cover={cover}
        hero={d.kind === "album"}
      />
      <PlayShuffleBar tracks={items} />
      {d.kind === "album" ? (
        <div>
          {items.map((t, i) => (
            <AlbumTrack key={t.id} items={items} t={t} i={i} />
          ))}
        </div>
      ) : (
        <TrackList tracks={items} />
      )}
      {(hasMore || loading) && <div ref={sentinel}><Spinner /></div>}
    </>
  );
}

function AlbumTrack({ items, t, i }: { items: Track[]; t: Track; i: number }) {
  const { playQueue } = usePlayer();
  return <TrackRow track={t} index={t.trackNo ?? i + 1} showAlbum={false} onPlay={() => playQueue(items, i)} />;
}

function EditRow({ t, onRemove, onDragEnd }: { t: Track; onRemove: () => void; onDragEnd: () => void }) {
  const controls = useDragControls();
  return (
    <Reorder.Item value={t} dragListener={false} dragControls={controls} onDragEnd={onDragEnd} className="flex items-center gap-3 bg-[var(--bg)] px-4 py-2" whileDrag={{ scale: 1.02 }}>
      <button aria-label={`Remove ${t.title} from this playlist`} onClick={onRemove} className="grid h-7 w-7 shrink-0 place-items-center rounded-full text-[var(--gold)] ring-1 ring-[var(--gold)]/50">
        <I.Minus width={16} height={16} />
      </button>
      <Artwork trackId={t.id} hasArt={t.hasArtwork} size={44} />
      <div className="min-w-0 flex-1">
        <div className="truncate text-[15px] text-[var(--ink)]">{t.title}</div>
        <div className="truncate text-[12.5px] text-[var(--mute)]">{t.artist}</div>
      </div>
      <div onPointerDown={(e) => controls.start(e)} className="grid h-10 w-10 shrink-0 cursor-grab place-items-center text-[var(--mute)]" style={{ touchAction: "none" }} aria-label="Drag to reorder">
        <I.Grip width={20} height={20} />
      </div>
    </Reorder.Item>
  );
}

function PlaylistDetail({ d }: { d: Extract<Detail, { kind: "playlist" }> }) {
  const { toast, bump, revision } = useApp();
  const { playQueue } = usePlayer();
  const [items, setItems] = useState<Track[] | null>(null);
  const [edit, setEdit] = useState(false);
  const latest = useRef<Track[]>([]);
  latest.current = items ?? [];

  useEffect(() => {
    api<{ items: Track[] }>(`/api/playlists/${d.id}`).then((r) => setItems(r.items)).catch(() => setItems([]));
  }, [d.id, revision]);

  const persist = async () => {
    try {
      await api(`/api/playlists/${d.id}/tracks`, { method: "PUT", body: { order: latest.current.map((t) => t.id) } });
    } catch (e) {
      toast((e as Error).message);
    }
  };
  const remove = async (t: Track) => {
    setItems((cur) => (cur ?? []).filter((x) => x.id !== t.id));
    await api(`/api/playlists/${d.id}/tracks`, { method: "DELETE", body: { trackId: t.id } }).catch((e) => toast((e as Error).message));
    toast("Removed from playlist");
    bump();
  };

  const total = (items ?? []).reduce((a, t) => a + t.durationSec, 0);
  return (
    <>
      <Header
        title={d.name}
        subtitle={items ? `${items.length} tracks · ${fmtTime(total)}` : ""}
        cover={items?.find((t) => t.hasArtwork) ?? items?.[0] ?? null}
        right={items && items.length > 0 ? (
          <button onClick={() => setEdit((e) => !e)} className="py-2 pl-3 text-[14px] font-medium text-[var(--accent-ink)]">{edit ? "Done" : "Edit"}</button>
        ) : undefined}
      />
      {items === null ? (
        <Spinner />
      ) : items.length === 0 ? (
        <Empty title="An empty playlist">Add songs from any track’s ⋯ menu.</Empty>
      ) : edit ? (
        <>
          <p className="px-4 pb-2 text-[12px] text-[var(--mute)]">Drag to reorder. Removing only takes a song out of this playlist — your music stays safe in Telegram.</p>
          <Reorder.Group axis="y" values={items} onReorder={setItems} as="div">
            {items.map((t) => (
              <EditRow key={t.id} t={t} onRemove={() => remove(t)} onDragEnd={persist} />
            ))}
          </Reorder.Group>
        </>
      ) : (
        <>
          <PlayShuffleBar tracks={items} />
          <div>
            {items.map((t, i) => (
              <TrackRow key={t.id} track={t} onPlay={() => playQueue(items, i)} />
            ))}
          </div>
        </>
      )}
    </>
  );
}

export default function DetailView({ detail }: { detail: Detail }) {
  return (
    <div className="pb-6">
      {detail.kind === "playlist" ? <PlaylistDetail d={detail} /> : <AlbumOrArtist d={detail} />}
    </div>
  );
}
