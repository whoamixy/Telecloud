"use client";
import type { CSSProperties } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { useEffect, useState } from "react";
import { Artwork, I, Sheet } from "./ui";
import { QUALITY_COPY } from "./QualityOptions";
import { useApp } from "./app-context";
import { usePlayer } from "@/player/PlayerProvider";
import { haptic } from "@/lib/haptics";
import { SLEEP_PRESETS_MIN, sleepLabel, type SleepMode } from "@/player/sleepTimer";
import { api, artworkUrl, fmtTime } from "@/services/api";
import { dominantAccent } from "@/lib/dominant";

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

/* ---------------------- cover-driven accent (§5.3) ---------------------- */
const artAccentCache = new Map<string, string>();

/** Dominant colour of the current cover, computed once per track (cached). */
function useArtAccent(trackId: string | null, hasArt: boolean): string | null {
  const [accent, setAccent] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    void (async () => {
      await Promise.resolve(); // hop: state updates below are async-reachable
      if (!alive) return;
      if (!trackId || !hasArt) {
        setAccent(null);
        return;
      }
      const hit = artAccentCache.get(trackId);
      if (hit) {
        setAccent(hit);
        return;
      }
      const img = new Image();
      img.onload = () => {
        try {
          const size = 48;
          const canvas = document.createElement("canvas");
          canvas.width = size;
          canvas.height = size;
          const ctx = canvas.getContext("2d", { willReadFrequently: true });
          if (!ctx) return;
          ctx.drawImage(img, 0, 0, size, size);
          const color = dominantAccent(ctx.getImageData(0, 0, size, size).data);
          if (!color) return;
          artAccentCache.set(trackId, color);
          if (alive) setAccent(color);
        } catch {
          /* tainted canvas or decode failure — keep the default accent */
        }
      };
      img.src = artworkUrl(trackId, 96);
    })();
    return () => {
      alive = false;
    };
  }, [trackId, hasArt]);
  return accent;
}

export function MiniPlayer({ onOpen }: { onOpen: () => void }) {
  const { current, playing, toggle, next, position, duration, buffering } = usePlayer();
  if (!current) return null;
  return (
    <motion.div initial={{ y: 30, opacity: 0 }} animate={{ y: 0, opacity: 1 }} className="fixed inset-x-3 z-40 mx-auto max-w-xl" style={{ bottom: "calc(env(safe-area-inset-bottom) + 66px)" }}>
      <div className="relative overflow-hidden rounded-[16px] bg-[var(--panel)]/95 ring-1 ring-[var(--sep)] backdrop-blur-xl shadow-[var(--shadow)]">
        <div className="flex items-center gap-3 p-2 pr-3">
          <button
            onClick={() => {
              haptic("light");
              onOpen();
            }}
            className="flex min-w-0 flex-1 items-center gap-3 text-left"
            aria-label="Open player"
          >
            <Artwork trackId={current.id} hasArt={current.hasArtwork} size={44} rounded="rounded-[10px]" />
            <span className="min-w-0">
              <span className="block truncate text-[14.5px] font-medium text-[var(--ink)]">{current.title}</span>
              <span className="block truncate text-[12.5px] text-[var(--mute)]">{buffering ? "Buffering…" : current.artist}</span>
            </span>
          </button>
          <button
            onClick={() => {
              haptic("light");
              toggle();
            }}
            aria-label={playing ? "Pause" : "Play"}
            className="grid h-10 w-10 place-items-center text-[var(--ink)] active:opacity-60"
          >
            {playing ? <I.Pause width={24} height={24} /> : <I.Play width={24} height={24} />}
          </button>
          <button
            onClick={() => {
              haptic("light");
              next();
            }}
            aria-label="Next"
            className="grid h-10 w-9 place-items-center text-[var(--ink)] active:opacity-60"
          >
            <I.Next width={24} height={24} />
          </button>
        </div>
        <div className="absolute inset-x-0 bottom-0 h-[2px] bg-[var(--fill-strong)]">
          <div className="h-full bg-[var(--accent)]" style={{ width: `${duration ? Math.min(100, (position / duration) * 100) : 0}%` }} />
        </div>
      </div>
    </motion.div>
  );
}

/* ------------------------------ sleep timer ------------------------------- */

function SleepTimerSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { sleep, startSleepTimer, cancelSleepTimer } = usePlayer();
  const [now, setNow] = useState(() => Date.now());
  const [custom, setCustom] = useState("");

  // Live remaining-time display (only ticks while the sheet is open).
  useEffect(() => {
    if (!open || !sleep) return;
    const id = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(id);
  }, [open, sleep]);

  const pick = (mode: SleepMode) => {
    startSleepTimer(mode);
  };
  const active = sleep != null;
  const remaining = sleepLabel(sleep, now);

  return (
    <Sheet open={open} onClose={onClose} title="Sleep Timer">
      {active && (
        <div className="mb-5 rounded-[18px] bg-[var(--fill)] p-4 text-center">
          <div className="text-[12px] font-semibold uppercase tracking-wider text-[var(--accent)]">{sleep!.mode.kind === "eot" ? "End of track" : "Timer running"}</div>
          <div className="mt-1 text-[34px] font-bold tabular-nums tracking-tight text-[var(--ink)]">{remaining}</div>
          <button
            onClick={() => {
              cancelSleepTimer();
              onClose();
            }}
            className="mt-3 rounded-full bg-[var(--accent)] px-5 py-2 text-[13.5px] font-semibold text-white active:opacity-85"
          >
            Cancel timer
          </button>
        </div>
      )}

      <div className="mb-2 text-[13px] font-semibold uppercase tracking-wider text-[var(--mute)]">{active ? "Change to" : "Start in"}</div>
      <div className="grid grid-cols-3 gap-2.5">
        {SLEEP_PRESETS_MIN.map((m) => {
          const isOn = sleep?.mode.kind === "min" && sleep.mode.minutes === m;
          return (
            <button
              key={m}
              onClick={() => {
                haptic("selection");
                pick({ kind: "min", minutes: m });
              }}
              className={`rounded-[14px] py-3.5 text-[15px] font-semibold transition-colors ${isOn ? "bg-[var(--accent)] text-white" : "bg-[var(--fill)] text-[var(--ink)] active:bg-[var(--fill-strong)]"}`}
            >
              {m} min
            </button>
          );
        })}
      </div>

      <button
        onClick={() => {
          haptic("selection");
          pick({ kind: "eot" });
        }}
        className={`mt-2.5 flex w-full items-center justify-between rounded-[14px] px-4 py-3.5 text-[15px] font-medium ${sleep?.mode.kind === "eot" ? "bg-[var(--accent)] text-white" : "bg-[var(--fill)] text-[var(--ink)] active:bg-[var(--fill-strong)]"}`}
      >
        End of track
        <I.Chevron width={16} height={16} className="opacity-70" />
      </button>

      <div className="mt-4 flex items-center gap-2">
        <input
          type="number"
          min={1}
          max={1440}
          inputMode="numeric"
          value={custom}
          onChange={(e) => setCustom(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && Number(custom) >= 1) pick({ kind: "min", minutes: Number(custom) });
          }}
          placeholder="Minutes"
          className="h-11 min-w-0 flex-1 rounded-[14px] bg-[var(--fill)] px-4 text-[15px] text-[var(--ink)] outline-none ring-1 ring-[var(--sep)] placeholder:text-[var(--mute)] focus:ring-[var(--accent)]"
        />
        <button
          onClick={() => {
            if (Number(custom) >= 1) {
              haptic("selection");
              pick({ kind: "min", minutes: Number(custom) });
            }
          }}
          disabled={!(Number(custom) >= 1)}
          className="h-11 rounded-[14px] bg-[var(--accent)] px-5 text-[14.5px] font-semibold text-white disabled:opacity-30"
        >
          Start
        </button>
      </div>

      <p className="mt-4 text-center text-[11.5px] leading-relaxed text-[var(--mute)]">
        When the timer ends playback fades out, pauses, and your volume is restored. The timer keeps running if you switch screens or pause.
      </p>
    </Sheet>
  );
}

/* -------------------------------- full player ----------------------------- */

export function FullPlayer({ open, onClose, onQueue }: { open: boolean; onClose: () => void; onQueue: () => void }) {
  const p = usePlayer();
  const { prefs, openTrack } = useApp();
  const t = p.current;
  const [favBusy, setFavBusy] = useState(false);
  const [sleepOpen, setSleepOpen] = useState(false);
  // Cover-driven accent: overrides --accent for this sheet only (§5.3).
  const artAccent = useArtAccent(t?.id ?? null, Boolean(t?.hasArtwork));

  const toggleFav = async () => {
    if (!t || favBusy) return;
    setFavBusy(true);
    haptic("selection");
    try {
      const r = await api<{ favorite: boolean }>(`/api/track/${t.id}/favorite`, { method: "POST", body: { favorite: !t.favorite } });
      p.updateTrack({ ...t, favorite: r.favorite });
    } finally {
      setFavBusy(false);
    }
  };

  // Pure badge (no clock in render): minutes left, or "End" for end-of-track.
  // The sheet shows the live mm:ss countdown.
  const sleepBadge = p.sleep ? (p.sleep.mode.kind === "min" ? `${p.sleep.mode.minutes}m` : "End") : null;

  return (
    <>
    <AnimatePresence>
      {open && t && (
        <motion.div
          className="fixed inset-0 z-50 flex flex-col bg-[var(--bg)]"
          style={artAccent ? ({ "--accent": artAccent } as CSSProperties) : undefined}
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
          {/* Dynamic artwork-blur backdrop (theme changes with the art itself) */}
          {t.hasArtwork && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={artworkUrl(t.id)} alt="" className="pointer-events-none absolute inset-0 -z-10 h-full w-full scale-125 object-cover opacity-[0.2] blur-3xl" aria-hidden onError={(e) => ((e.target as HTMLImageElement).style.display = "none")} />
          )}
          <div className="pointer-events-none absolute inset-x-0 top-0 -z-10 h-1/2 bg-gradient-to-b from-[var(--accent)]/10 to-transparent" aria-hidden />
          <div className="mx-auto flex h-full w-full max-w-md flex-col px-7 pb-[calc(env(safe-area-inset-bottom)+22px)] pt-[calc(env(safe-area-inset-top)+10px)]" onPointerDownCapture={(e) => { if ((e.target as HTMLElement).closest("input,button")) e.stopPropagation(); }}>
            <div className="flex items-center justify-between">
              <button onClick={onClose} aria-label="Close player" className="-ml-2 grid h-11 w-11 place-items-center text-[var(--mute)]">
                <I.Down width={26} height={26} />
              </button>
              <div className="text-[11px] font-semibold uppercase tracking-[0.28em] text-[var(--accent)]/90">Now playing</div>
              <button onClick={() => openTrack(t)} aria-label="Track options" className="-mr-2 grid h-11 w-11 place-items-center text-[var(--mute)]">
                <I.More width={22} height={22} />
              </button>
            </div>

            <div className="flex min-h-0 flex-1 items-center justify-center py-5">
              <motion.div animate={{ scale: p.playing ? 1 : 0.9 }} transition={{ type: "spring", damping: 24, stiffness: 220 }} className="aspect-square w-full max-w-[340px] shadow-[0_30px_80px_-20px_rgba(0,0,0,0.6)]">
                <Artwork trackId={t.id} hasArt={t.hasArtwork} w={512} className="h-full w-full" rounded="rounded-[20px]" />
              </motion.div>
            </div>

            <div className="flex items-end justify-between gap-4">
              <div className="min-w-0">
                <div className="truncate text-[25px] font-bold leading-tight tracking-tight text-[var(--ink)]">{t.title}</div>
                <div className="mt-0.5 truncate text-[16px] font-medium text-[var(--accent)]">{t.artist}</div>
              </div>
              <button onClick={toggleFav} aria-label="Favorite" className={`mb-1 grid h-11 w-11 shrink-0 place-items-center ${t.favorite ? "text-[var(--accent)]" : "text-[var(--mute)]"}`}>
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
              <div className="mt-2 flex gap-2 rounded-xl bg-red-500/10 p-3 text-[12.5px] leading-snug text-red-500 ring-1 ring-red-500/30">
                <I.Warn width={16} height={16} className="mt-px shrink-0" />
                {p.error}
              </div>
            )}

            <div className="mt-3 flex items-center justify-between">
              <button
                onClick={() => {
                  haptic("selection");
                  p.toggleShuffle();
                }}
                aria-label="Shuffle"
                aria-pressed={p.shuffle}
                className={`grid h-11 w-11 place-items-center ${p.shuffle ? "text-[var(--accent)]" : "text-[var(--mute)]"}`}
              >
                <I.Shuffle />
              </button>
              <button
                onClick={() => {
                  haptic("light");
                  p.prev();
                }}
                aria-label="Previous"
                className="grid h-14 w-14 place-items-center text-[var(--ink)] active:opacity-60"
              >
                <I.Prev width={32} height={32} />
              </button>
              <button
                onClick={() => {
                  haptic("medium");
                  p.toggle();
                }}
                aria-label={p.playing ? "Pause" : "Play"}
                className="grid h-[72px] w-[72px] place-items-center rounded-full bg-[var(--accent)] text-white active:scale-95"
                style={artAccent ? { boxShadow: `0 8px 30px -8px ${artAccent}73` } : { boxShadow: "0 8px 30px -8px rgba(250,45,72,0.45)" }}
              >
                {p.buffering ? <span className="h-6 w-6 animate-spin rounded-full border-2 border-white/40 border-t-white" /> : p.playing ? <I.Pause width={30} height={30} /> : <I.Play width={30} height={30} className="translate-x-[2px]" />}
              </button>
              <button
                onClick={() => {
                  haptic("light");
                  p.next();
                }}
                aria-label="Next"
                className="grid h-14 w-14 place-items-center text-[var(--ink)] active:opacity-60"
              >
                <I.Next width={32} height={32} />
              </button>
              <button
                onClick={() => {
                  haptic("selection");
                  p.cycleRepeat();
                }}
                aria-label={`Repeat ${p.repeat}`}
                className={`relative grid h-11 w-11 place-items-center ${p.repeat !== "off" ? "text-[var(--accent)]" : "text-[var(--mute)]"}`}
              >
                <I.Repeat />
                {p.repeat === "one" && <span className="absolute right-1.5 top-1.5 grid h-3.5 w-3.5 place-items-center rounded-full bg-[var(--accent)] text-[9px] font-bold text-white">1</span>}
              </button>
            </div>

            <div className="mt-5 flex items-center justify-between gap-2">
              {p.canSetVolume ? (
                <div className="flex min-w-0 flex-1 items-center gap-2 text-[var(--mute)]">
                  <I.Volume width={18} height={18} />
                  <Range value={p.volume} max={1} onChange={p.setVolume} label="Volume" />
                </div>
              ) : (
                <span className="min-w-0 flex-1 text-[11.5px] leading-snug text-[var(--mute)]">Use your iPhone’s volume buttons.</span>
              )}
              <button onClick={() => openTrack(t)} className="shrink-0 rounded-full px-3 py-1.5 text-[11.5px] font-medium tracking-wide text-[var(--accent)] ring-1 ring-[var(--accent)]/40" title={t.source}>
                {QUALITY_COPY[prefs.quality].label} · {t.sourceLossless ? "Lossless src" : "Lossy src"}
              </button>
              <button onClick={() => { haptic("selection"); setSleepOpen(true); }} aria-label="Sleep timer" className={`relative grid h-11 w-11 shrink-0 place-items-center ${p.sleep ? "text-[var(--accent)]" : "text-[var(--mute)]"}`}>
                <I.Moon width={22} height={22} />
                {sleepBadge && p.sleep?.mode.kind === "min" && (
                  <span className="absolute -bottom-0.5 text-[8.5px] font-bold tabular-nums text-[var(--accent)]">{sleepBadge}</span>
                )}
              </button>
              <button onClick={() => { haptic("selection"); onQueue(); }} aria-label="Up Next" className="grid h-11 w-11 shrink-0 place-items-center text-[var(--mute)]">
                <I.Queue width={22} height={22} />
              </button>
            </div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
    <SleepTimerSheet open={sleepOpen} onClose={() => setSleepOpen(false)} />
    </>
  );
}

/* -------------------------------- up next --------------------------------- */

export function QueueSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const p = usePlayer();
  return (
    <Sheet open={open} onClose={onClose} title="Up Next" tall>
      {p.upcoming.length === 0 ? (
        <p className="py-10 text-center text-[14px] text-[var(--mute)]">The queue is empty.</p>
      ) : (
        <ul>
          {p.upcoming.map((t, i) => {
            const isCur = i === p.index;
            return (
              <li key={`${t.id}-${i}`} className={`flex items-center gap-3 border-b border-[var(--sep)] py-2.5 ${i < p.index ? "opacity-45" : ""}`}>
                <button onClick={() => p.jumpTo(i)} className="flex min-w-0 flex-1 items-center gap-3 text-left">
                  <Artwork trackId={t.id} hasArt={t.hasArtwork} size={42} rounded="rounded-[10px]" />
                  <span className="min-w-0">
                    <span className={`block truncate text-[14.5px] font-medium ${isCur ? "text-[var(--accent)]" : "text-[var(--ink)]"}`}>{t.title}</span>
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
      <p className="pt-4 text-center text-[11.5px] text-[var(--mute)]">Removing from the queue never touches your stored music.</p>
    </Sheet>
  );
}
