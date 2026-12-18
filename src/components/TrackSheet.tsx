"use client";
import { useCallback, useEffect, useState } from "react";
import { Artwork, I, Sheet, Spinner } from "./ui";
import { QualityOptions } from "./QualityOptions";
import { useApp } from "./app-context";
import { usePlayer } from "@/player/PlayerProvider";
import { api, fmtBytes, type PlaylistSummary, type Quality, type Track, type TrackDetail } from "@/services/api";
import { haptic } from "@/lib/haptics";

function Action({ icon, label, onClick, active }: { icon: React.ReactNode; label: string; onClick: () => void; active?: boolean }) {
  return (
    <button
      onClick={() => {
        haptic("light");
        onClick();
      }}
      className="flex w-full items-center gap-4 py-3 text-left t-body text-[var(--ink)] active:opacity-60"
    >
      <span className={active ? "text-[var(--gold)]" : "text-[var(--mute)]"}>{icon}</span>
      {label}
    </button>
  );
}

export function TrackSheet({ track, onClose }: { track: Track | null; onClose: () => void }) {
  const { prefs, setPrefs, toast, bump } = useApp();
  const { playNext, addToQueue, updateTrack } = usePlayer();
  const [t, setT] = useState<Track | null>(track);
  const [detail, setDetail] = useState<TrackDetail | null>(null);
  const [view, setView] = useState<"main" | "playlists">("main");
  const [lists, setLists] = useState<PlaylistSummary[] | null>(null);
  const [newName, setNewName] = useState("");

  useEffect(() => {
    if (!track) return;
    setT(track);
    setDetail(null);
    setView("main");
    api<TrackDetail>(`/api/track/${track.id}`).then(setDetail).catch(() => undefined);
  }, [track]);

  // poll while any version is being prepared
  useEffect(() => {
    if (!track || !detail?.qualities.some((q) => q.state === "processing")) return;
    const i = setInterval(() => api<TrackDetail>(`/api/track/${track.id}`).then(setDetail).catch(() => undefined), 4000);
    return () => clearInterval(i);
  }, [track, detail]);

  const prepare = useCallback(
    async (q: Quality) => {
      if (!t) return;
      try {
        await api(`/api/track/${t.id}/versions`, { method: "POST", body: { quality: q } });
        toast("Preparing version — it will be stored as a separate file in Telegram");
        setDetail(await api<TrackDetail>(`/api/track/${t.id}`));
      } catch (e) {
        toast((e as Error).message);
      }
    },
    [t, toast],
  );

  const fav = async () => {
    if (!t) return;
    const r = await api<{ favorite: boolean }>(`/api/track/${t.id}/favorite`, { method: "POST", body: { favorite: !t.favorite } });
    const nt = { ...t, favorite: r.favorite };
    setT(nt);
    updateTrack(nt);
    bump();
  };

  const openLists = async () => {
    setView("playlists");
    setLists((await api<{ items: PlaylistSummary[] }>("/api/playlists")).items);
  };
  const addTo = async (id: number) => {
    if (!t) return;
    await api(`/api/playlists/${id}/tracks`, { method: "POST", body: { trackId: t.id } });
    toast("Added to playlist");
    bump();
    onClose();
  };
  const createAndAdd = async () => {
    if (!t || !newName.trim()) return;
    const p = await api<PlaylistSummary>("/api/playlists", { method: "POST", body: { name: newName } });
    setNewName("");
    await addTo(p.id);
  };

  const orig = detail?.original;
  const needsRecovery = detail && (!orig || orig.status === "missing" || orig.status === "failed");

  return (
    <Sheet open={!!track} onClose={onClose} tall={view === "main"}>
      {t && (
        <>
          <div className="flex items-center gap-4 pb-4 pt-1">
            <Artwork trackId={t.id} hasArt={t.hasArtwork} size={64} rounded="rounded-xl" />
            <div className="min-w-0">
              <div className="truncate text-[20px] font-semibold tracking-tight text-[var(--ink)]">{t.title}</div>
              <div className="truncate text-[14px] text-[var(--mute)]">{t.artist}</div>
              <div className="truncate text-[12.5px] text-[var(--mute)]/80">{t.album}</div>
            </div>
          </div>

          {view === "playlists" ? (
            <div>
              <button onClick={() => setView("main")} className="mb-2 flex items-center gap-1 text-[13px] text-[var(--gold)]">
                <I.Back width={16} height={16} /> Back
              </button>
              <div className="mb-3 flex gap-2">
                <input value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="New playlist name" className="h-11 min-w-0 flex-1 rounded-xl bg-[var(--fill)] px-4 text-[15px] text-[var(--ink)] outline-none ring-1 ring-[var(--sep)] placeholder:text-[var(--mute)] focus:ring-[var(--accent)]" />
                <button onClick={createAndAdd} disabled={!newName.trim()} className="rounded-xl px-4 text-[14px] font-semibold text-white disabled:opacity-30 bg-[var(--accent-ink)]">Create</button>
              </div>
              {lists === null ? <Spinner /> : lists.length === 0 ? <p className="py-4 text-[13px] text-[var(--mute)]">No playlists yet — create the first one above.</p> : lists.map((p) => (
                <button key={p.id} onClick={() => addTo(p.id)} className="flex w-full items-center justify-between border-b border-[var(--sep)] py-3.5 text-left t-body text-[var(--ink)] active:opacity-60">
                  {p.name}
                  <span className="text-[12.5px] text-[var(--mute)]">{p.tracks} tracks</span>
                </button>
              ))}
            </div>
          ) : (
            <>
              <div className="border-y border-[var(--sep)] py-1">
                <Action icon={<I.Plus width={20} height={20} />} label="Play next" onClick={() => { playNext(t); toast("Playing next"); onClose(); }} />
                <Action icon={<I.Queue width={20} height={20} />} label="Add to queue" onClick={() => { haptic("light"); addToQueue(t); toast("Added to queue"); onClose(); }} />
                <Action icon={<I.Playlist width={20} height={20} />} label="Add to playlist" onClick={openLists} />
                <Action icon={<I.Heart width={20} height={20} filled={t.favorite} />} label={t.favorite ? "Remove from favorites" : "Add to favorites"} active={t.favorite} onClick={fav} />
              </div>

              <h3 className="mb-1 mt-6 text-[17px] font-semibold tracking-tight text-[var(--ink)]">Audio & backup</h3>
              <div className="mb-4 rounded-[16px] bg-[var(--fill)] p-4 ring-1 ring-[var(--sep)]">
                <div className="text-[13px] text-[var(--mute)]">Original file</div>
                <div className="mt-0.5 text-[14.5px] text-[var(--ink)]">{t.source}</div>
                <div className="mt-0.5 truncate text-[12px] text-[var(--mute)]">{t.filename}</div>
                <div className="mt-3 flex items-start gap-2 text-[12.5px] leading-snug">
                  {detail === null ? (
                    <span className="text-[var(--mute)]">Checking backup…</span>
                  ) : needsRecovery ? (
                    <>
                      <I.Warn width={15} height={15} className="mt-px shrink-0 text-red-500" />
                      <span className="text-red-500">Recovery needed — the original copy is not accessible in Telegram storage right now. Open Settings → Recovery.</span>
                    </>
                  ) : (
                    <>
                      <I.Shield width={15} height={15} className="mt-px shrink-0 text-[var(--gold)]" />
                      <span className="text-[var(--mute)]">
                        Original stored unchanged in your private Telegram channel · {fmtBytes(orig!.sizeBytes)} ·{" "}
                        {orig!.status === "verified" ? `verified ${orig!.verifiedAt?.slice(0, 10)}` : "stored (read-check pending)"}
                      </span>
                    </>
                  )}
                </div>
              </div>

              {detail ? (
                <QualityOptions selected={prefs.quality} onSelect={(q) => setPrefs({ quality: q })} rows={detail.qualities} onPrepare={prepare} />
              ) : (
                <Spinner />
              )}
              <p className="mt-4 text-center text-[11.5px] text-[var(--mute)]">
                Track ID <span className="select-all font-mono text-[var(--mute)]">{t.id}</span>
              </p>
            </>
          )}
        </>
      )}
    </Sheet>
  );
}
