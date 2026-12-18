"use client";
import { Reorder, useDragControls } from "framer-motion";
import { useEffect, useRef, useState } from "react";
import { Artwork, Empty, I, Spinner } from "@/components/ui";
import { PlayShuffleBar, TrackList, TrackRow } from "@/components/TrackRow";
import { useApp, type Detail } from "@/components/app-context";
import { useInfinite } from "@/hooks/useInfinite";
import { usePlayer } from "@/player/PlayerProvider";
import { api, fmtTime, type Track } from "@/services/api";

function Header({ title, subtitle, cover, right }: { title: string; subtitle?: string; cover?: Track; right?: React.ReactNode }) {
  const { back } = useApp();
  return (
    <header className="px-5 pt-[calc(env(safe-area-inset-top)+12px)]">
      <div className="flex items-center justify-between">
        <button onClick={back} className="-ml-2 flex items-center gap-0.5 py-2 pr-3 text-[14px] font-medium text-[var(--accent)]">
          <I.Back width={20} height={20} /> Back
        </button>
        {right}
      </div>
      <div className="mt-3 flex items-end gap-5">
        {cover !== undefined && <Artwork trackId={cover?.id} hasArt={cover?.hasArtwork} size={124} rounded="rounded-2xl" />}
        <div className="min-w-0 pb-1">
          <h1 className="text-[27px] font-bold leading-tight tracking-tight text-[var(--ink)]">{title}</h1>
          {subtitle && <p className="mt-1 text-[13.5px] text-[var(--mute)]">{subtitle}</p>}
        </div>
      </div>
      <div className="h-5" />
    </header>
  );
}

function AlbumOrArtist({ d }: { d: Extract<Detail, { kind: "album" | "artist" }> }) {
  const url = d.kind === "album" ? `/api/library?album=${encodeURIComponent(d.album)}&artist=${encodeURIComponent(d.artist)}` : `/api/library?artist=${encodeURIComponent(d.artist)}&sort=artist`;
  const { items, hasMore, loading, sentinel, total } = useInfinite<Track>((o) => `${url}&offset=${o}&limit=60`, [url], 60);
  const dur = items.reduce((a, t) => a + t.durationSec, 0);
  const year = items.find((t) => t.year)?.year;
  return (
    <>
      <Header
        title={d.kind === "album" ? d.album : d.artist}
        subtitle={
          d.kind === "album"
            ? `${d.artist} · ${total ?? "…"} tracks${year ? ` · ${year}` : ""} · ${fmtTime(dur)}`
            : `${total ?? "…"} tracks`
        }
        cover={items.find((t) => t.hasArtwork) ?? items[0] ?? null as unknown as Track | undefined}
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
    <Reorder.Item value={t} dragListener={false} dragControls={controls} onDragEnd={onDragEnd} className="flex items-center gap-3 bg-[var(--bg)] px-5 py-2" whileDrag={{ scale: 1.02 }}>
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
        cover={items?.find((t) => t.hasArtwork) ?? items?.[0] ?? (null as unknown as Track | undefined)}
        right={items && items.length > 0 ? (
          <button onClick={() => setEdit((e) => !e)} className="py-2 pl-3 text-[14px] font-medium text-[var(--accent)]">{edit ? "Done" : "Edit"}</button>
        ) : undefined}
      />
      {items === null ? (
        <Spinner />
      ) : items.length === 0 ? (
        <Empty title="An empty playlist">Add songs from any track’s ⋯ menu.</Empty>
      ) : edit ? (
        <>
          <p className="px-5 pb-2 text-[12px] text-[var(--mute)]">Drag to reorder. Removing only takes a song out of this playlist — your music stays safe in Telegram.</p>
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
