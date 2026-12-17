"use client";
import { useEffect, useState } from "react";
import { Artwork, Empty, I, Spinner } from "@/components/ui";
import { useApp } from "@/components/app-context";
import { api, fmtTime, type PlaylistSummary } from "@/services/api";

function Mosaic({ covers }: { covers: string[] }) {
  if (!covers.length) return <Artwork className="aspect-square w-full" rounded="rounded-[14px]" />;
  if (covers.length < 4) return <Artwork trackId={covers[0]} hasArt className="aspect-square w-full" rounded="rounded-[14px]" />;
  return (
    <div className="grid aspect-square w-full grid-cols-2 gap-px overflow-hidden rounded-[14px] bg-[var(--fill)] ring-1 ring-[var(--sep)]">
      {covers.slice(0, 4).map((c) => (
        <Artwork key={c} trackId={c} hasArt className="h-full w-full" rounded="rounded-none" />
      ))}
    </div>
  );
}

export default function Playlists({ embedded }: { embedded?: boolean }) {
  const { open, revision, bump, toast } = useApp();
  const [items, setItems] = useState<PlaylistSummary[] | null>(null);
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("");

  useEffect(() => {
    api<{ items: PlaylistSummary[] }>("/api/playlists").then((r) => setItems(r.items)).catch(() => setItems([]));
  }, [revision]);

  const create = async () => {
    if (!name.trim()) return;
    try {
      const p = await api<PlaylistSummary>("/api/playlists", { method: "POST", body: { name } });
      setName("");
      setCreating(false);
      bump();
      open({ kind: "playlist", id: p.id, name: p.name });
    } catch (e) {
      toast((e as Error).message);
    }
  };

  const newButton = (
    <button onClick={() => setCreating((v) => !v)} className="flex items-center gap-1.5 rounded-full px-3.5 py-2 text-[13px] font-medium text-[var(--accent)] ring-1 ring-[var(--accent)]/40 active:bg-[var(--fill)]">
      <I.Plus width={16} height={16} /> New
    </button>
  );

  return (
    <div className="pb-6">
      {embedded ? (
        <div className="flex justify-end px-5 pb-1 pt-2">{newButton}</div>
      ) : (
        <header className="flex items-end justify-between px-5 pt-[calc(env(safe-area-inset-top)+28px)]">
          <h1 className="text-[34px] font-bold leading-none tracking-tight text-[var(--ink)]">Playlists</h1>
          {newButton}
        </header>
      )}

      {creating && (
        <div className="mx-5 mt-4 flex gap-2">
          <input autoFocus value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === "Enter" && create()} placeholder="Playlist name" maxLength={80} className="h-12 min-w-0 flex-1 rounded-2xl bg-[var(--fill)] px-4 text-[16px] text-[var(--ink)] outline-none ring-1 ring-[var(--sep)] placeholder:text-[var(--mute)] focus:ring-[var(--accent)]" />
          <button onClick={create} disabled={!name.trim()} className="rounded-2xl bg-[var(--accent)] px-5 text-[14px] font-medium text-white disabled:opacity-30">
            Create
          </button>
        </div>
      )}

      <div className={embedded ? "mt-3" : "mt-6"}>
        {items === null ? (
          <Spinner />
        ) : items.length === 0 ? (
          <Empty title="No playlists yet">Create a playlist, then add songs from any track’s menu.</Empty>
        ) : (
          <div className="grid grid-cols-2 gap-x-4 gap-y-6 px-5">
            {items.map((p) => (
              <button key={p.id} onClick={() => open({ kind: "playlist", id: p.id, name: p.name })} className="text-left active:opacity-70">
                <Mosaic covers={p.covers} />
                <div className="mt-2 truncate text-[15.5px] font-semibold text-[var(--ink)]">{p.name}</div>
                <div className="text-[12.5px] text-[var(--mute)]">
                  {p.tracks} {p.tracks === 1 ? "track" : "tracks"}
                  {p.durationSec ? ` · ${fmtTime(p.durationSec)}` : ""}
                </div>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
