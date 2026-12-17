"use client";
import { AnimatePresence, motion } from "framer-motion";
import { useState } from "react";
import { Artwork, I, Sheet } from "./ui";
import { QUALITY_COPY } from "./QualityOptions";
import { useApp } from "./app-context";
import { usePlayer } from "@/player/PlayerProvider";
import { api, artworkUrl, fmtTime } from "@/services/api";

function Range({ value, max, onChange, label }: { value: number; max: number; onChange: (v: number) => void; label: string }) {
  const pct = max > 0 ? Math.min(100, (value / max) * 100) : 0;
  return (
    <input
      type="range"
      aria-label={label}
      className="seek"
      min={0}
      max={max || 1}
      step={max > 20 ? 0.25 : 0.01}
      value={Math.min(value, max || 1)}
      onChange={(e) => onChange(Number(e.target.value))}
      style={{ ["--p" as string]: `${pct}%` }}
    />
  );
}

export function MiniPlayer({ onOpen }: { onOpen: () => void }) {
  const { current, playing, toggle, next, position, duration, buffering } = usePlayer();
  if (!current) return null;
  return (
    <motion.div initial={{ y: 30, opacity: 0 }} animate={{ y: 0, opacity: 1 }} className="fixed inset-x-3 z-40 mx-auto max-w-xl" style={{ bottom: "calc(env(safe-area-inset-bottom) + 66px)" }}>
      <div className="relative overflow-hidden rounded-2xl bg-[#17171a]/95 ring-1 ring-white/[0.08] backdrop-blur-xl">
        <div className="flex items-center gap-3 p-2 pr-3">
          <button onClick={onOpen} className="flex min-w-0 flex-1 items-center gap-3 text-left" aria-label="Open player">
            <Artwork trackId={current.id} hasArt={current.hasArtwork} size={44} rounded="rounded-lg" />
            <span className="min-w-0">
              <span className="block truncate text-[14.5px] text-[var(--ink)]">{current.title}</span>
              <span className="block truncate text-[12.5px] text-[var(--mute)]">{buffering ? "Buffering…" : current.artist}</span>
            </span>
          </button>
          <button onClick={toggle} aria-label={playing ? "Pause" : "Play"} className="grid h-10 w-10 place-items-center text-[var(--ink)] active:opacity-60">
            {playing ? <I.Pause width={24} height={24} /> : <I.Play width={24} height={24} />}
          </button>
          <button onClick={next} aria-label="Next" className="grid h-10 w-9 place-items-center text-[var(--ink)] active:opacity-60">
            <I.Next width={24} height={24} />
          </button>
        </div>
        <div className="absolute inset-x-0 bottom-0 h-[2px] bg-white/10">
          <div className="h-full bg-[var(--gold)]" style={{ width: `${duration ? Math.min(100, (position / duration) * 100) : 0}%` }} />
        </div>
      </div>
    </motion.div>
  );
}

export function FullPlayer({ open, onClose, onQueue }: { open: boolean; onClose: () => void; onQueue: () => void }) {
  const p = usePlayer();
  const { prefs, openTrack } = useApp();
  const t = p.current;
  const [favBusy, setFavBusy] = useState(false);
  const toggleFav = async () => {
    if (!t || favBusy) return;
    setFavBusy(true);
    try {
      const r = await api<{ favorite: boolean }>(`/api/track/${t.id}/favorite`, { method: "POST", body: { favorite: !t.favorite } });
      p.updateTrack({ ...t, favorite: r.favorite });
    } finally {
      setFavBusy(false);
    }
  };
  return (
    <AnimatePresence>
      {open && t && (
        <motion.div
          className="fixed inset-0 z-50 flex flex-col bg-[var(--bg)]"
          initial={{ y: "100%" }}
          animate={{ y: 0 }}
          exit={{ y: "100%" }}
          transition={{ type: "spring", damping: 36, stiffness: 320 }}
          drag="y"
          dragConstraints={{ top: 0, bottom: 0 }}
          dragElastic={{ top: 0, bottom: 0.6 }}
          onDragEnd={(_, i) => {
            if (i.offset.y > 140 || i.velocity.y > 700) onClose();
          }}
        >
          {t.hasArtwork && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={artworkUrl(t.id)} alt="" className="pointer-events-none absolute inset-0 -z-10 h-full w-full scale-125 object-cover opacity-[0.12] blur-3xl" aria-hidden onError={(e) => ((e.target as HTMLImageElement).style.display = "none")} />
          )}
          <div className="mx-auto flex h-full w-full max-w-md flex-col px-7 pb-[calc(env(safe-area-inset-bottom)+22px)] pt-[calc(env(safe-area-inset-top)+10px)]" onPointerDownCapture={(e) => { if ((e.target as HTMLElement).closest("input,button")) e.stopPropagation(); }}>
            <div className="flex items-center justify-between">
              <button onClick={onClose} aria-label="Close player" className="-ml-2 grid h-10 w-10 place-items-center text-[var(--mute)]">
                <I.Down width={26} height={26} />
              </button>
              <div className="text-[11px] uppercase tracking-[0.28em] text-[var(--gold)]/80">Now playing</div>
              <button onClick={() => openTrack(t)} aria-label="Track options" className="-mr-2 grid h-10 w-10 place-items-center text-[var(--mute)]">
                <I.More width={22} height={22} />
              </button>
            </div>

            <div className="flex min-h-0 flex-1 items-center justify-center py-5">
              <motion.div animate={{ scale: p.playing ? 1 : 0.9 }} transition={{ type: "spring", damping: 24, stiffness: 220 }} className="aspect-square w-full max-w-[340px] shadow-[0_30px_80px_-20px_rgba(0,0,0,0.9)]">
                <Artwork trackId={t.id} hasArt={t.hasArtwork} className="h-full w-full" rounded="rounded-[18px]" />
              </motion.div>
            </div>

            <div className="flex items-end justify-between gap-4">
              <div className="min-w-0">
                <div className="truncate font-serif text-[26px] leading-tight text-[var(--ink)]">{t.title}</div>
                <div className="mt-0.5 truncate text-[16px] text-[var(--gold)]/90">{t.artist}</div>
              </div>
              <button onClick={toggleFav} aria-label="Favorite" className={`mb-1 grid h-10 w-10 shrink-0 place-items-center ${t.favorite ? "text-[var(--gold)]" : "text-[var(--mute)]"}`}>
                <I.Heart width={24} height={24} filled={t.favorite} />
              </button>
            </div>

            <div className="mt-5">
              <Range value={p.position} max={p.duration} onChange={p.seek} label="Seek" />
              <div className="mt-1.5 flex justify-between text-[12px] tabular-nums text-[var(--mute)]">
                <span>{fmtTime(p.position)}</span>
                <span>-{fmtTime(Math.max(0, p.duration - p.position))}</span>
              </div>
            </div>

            {p.error && (
              <div className="mt-2 flex gap-2 rounded-xl bg-red-500/[0.08] p-3 text-[12.5px] leading-snug text-red-200/90 ring-1 ring-red-400/20">
                <I.Warn width={16} height={16} className="mt-px shrink-0" />
                {p.error}
              </div>
            )}

            <div className="mt-3 flex items-center justify-between">
              <button onClick={p.toggleShuffle} aria-label="Shuffle" aria-pressed={p.shuffle} className={`grid h-11 w-11 place-items-center ${p.shuffle ? "text-[var(--gold)]" : "text-[var(--mute)]"}`}>
                <I.Shuffle />
              </button>
              <button onClick={p.prev} aria-label="Previous" className="grid h-14 w-14 place-items-center text-[var(--ink)] active:opacity-60">
                <I.Prev width={32} height={32} />
              </button>
              <button onClick={p.toggle} aria-label={p.playing ? "Pause" : "Play"} className="grid h-[72px] w-[72px] place-items-center rounded-full bg-[var(--gold)] text-black shadow-[0_8px_30px_-8px_rgba(201,169,97,0.55)] active:scale-95">
                {p.buffering ? <span className="h-6 w-6 animate-spin rounded-full border-2 border-black/20 border-t-black" /> : p.playing ? <I.Pause width={30} height={30} /> : <I.Play width={30} height={30} className="translate-x-[2px]" />}
              </button>
              <button onClick={p.next} aria-label="Next" className="grid h-14 w-14 place-items-center text-[var(--ink)] active:opacity-60">
                <I.Next width={32} height={32} />
              </button>
              <button onClick={p.cycleRepeat} aria-label={`Repeat ${p.repeat}`} className={`relative grid h-11 w-11 place-items-center ${p.repeat !== "off" ? "text-[var(--gold)]" : "text-[var(--mute)]"}`}>
                <I.Repeat />
                {p.repeat === "one" && <span className="absolute right-1.5 top-1.5 grid h-3.5 w-3.5 place-items-center rounded-full bg-[var(--gold)] text-[9px] font-bold text-black">1</span>}
              </button>
            </div>

            <div className="mt-5 flex items-center justify-between gap-3">
              {p.canSetVolume ? (
                <div className="flex flex-1 items-center gap-2 text-[var(--mute)]">
                  <I.Volume width={18} height={18} />
                  <Range value={p.volume} max={1} onChange={p.setVolume} label="Volume" />
                </div>
              ) : (
                <span className="flex-1 text-[11.5px] leading-snug text-[var(--mute)]/70">Use your iPhone’s volume buttons.</span>
              )}
              <button onClick={() => openTrack(t)} className="rounded-full px-3 py-1.5 text-[11.5px] tracking-wide text-[var(--gold)] ring-1 ring-[var(--gold)]/40" title={t.source}>
                {QUALITY_COPY[prefs.quality].label} · {t.sourceLossless ? "Lossless src" : "Lossy src"}
              </button>
              <button onClick={onQueue} aria-label="Queue" className="grid h-10 w-10 place-items-center text-[var(--mute)]">
                <I.Queue width={22} height={22} />
              </button>
            </div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

export function QueueSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const p = usePlayer();
  return (
    <Sheet open={open} onClose={onClose} title="Queue" tall>
      {p.upcoming.length === 0 ? (
        <p className="py-10 text-center text-[14px] text-[var(--mute)]">The queue is empty.</p>
      ) : (
        <ul>
          {p.upcoming.map((t, i) => {
            const isCur = i === p.index;
            return (
              <li key={`${t.id}-${i}`} className={`flex items-center gap-3 border-b border-white/[0.05] py-2.5 ${i < p.index ? "opacity-45" : ""}`}>
                <button onClick={() => p.jumpTo(i)} className="flex min-w-0 flex-1 items-center gap-3 text-left">
                  <Artwork trackId={t.id} hasArt={t.hasArtwork} size={42} rounded="rounded-lg" />
                  <span className="min-w-0">
                    <span className={`block truncate text-[14.5px] ${isCur ? "text-[var(--gold)]" : "text-[var(--ink)]"}`}>{t.title}</span>
                    <span className="block truncate text-[12.5px] text-[var(--mute)]">{isCur ? "Playing now" : t.artist}</span>
                  </span>
                </button>
                <button aria-label="Move up" disabled={i === 0} onClick={() => p.moveInQueue(i, i - 1)} className="grid h-8 w-8 place-items-center text-[var(--mute)] disabled:opacity-20">
                  <I.Down width={18} height={18} className="rotate-180" />
                </button>
                <button aria-label="Move down" disabled={i === p.upcoming.length - 1} onClick={() => p.moveInQueue(i, i + 1)} className="grid h-8 w-8 place-items-center text-[var(--mute)] disabled:opacity-20">
                  <I.Down width={18} height={18} />
                </button>
                <button aria-label="Remove from queue" disabled={isCur} onClick={() => p.removeFromQueue(i)} className="grid h-8 w-8 place-items-center text-[var(--mute)] disabled:opacity-20">
                  <I.Minus width={18} height={18} />
                </button>
              </li>
            );
          })}
        </ul>
      )}
      <p className="pt-4 text-center text-[11.5px] text-[var(--mute)]/70">Removing from the queue never touches your stored music.</p>
    </Sheet>
  );
}
