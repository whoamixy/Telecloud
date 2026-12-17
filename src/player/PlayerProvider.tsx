"use client";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { api, artworkUrl, streamUrl, type Prefs, type Track } from "@/services/api";
import { sleepExpired, startSleep, type SleepMode, type SleepState } from "@/player/sleepTimer";
import { haptic } from "@/lib/haptics";

export type Repeat = "off" | "all" | "one";

type State = { queue: Track[]; order: number[]; pos: number; shuffle: boolean; repeat: Repeat };

type Ctx = {
  current: Track | null;
  queue: Track[];
  upcoming: Track[];
  index: number;
  playing: boolean;
  buffering: boolean;
  position: number;
  duration: number;
  shuffle: boolean;
  repeat: Repeat;
  volume: number;
  canSetVolume: boolean;
  error: string | null;
  playQueue: (tracks: Track[], start?: number, opts?: { shuffle?: boolean; seek?: number }) => void;
  toggle: () => void;
  next: () => void;
  prev: () => void;
  seek: (t: number) => void;
  setVolume: (v: number) => void;
  toggleShuffle: () => void;
  cycleRepeat: () => void;
  playNext: (t: Track) => void;
  addToQueue: (t: Track) => void;
  removeFromQueue: (queueIndex: number) => void;
  jumpTo: (queueIndex: number) => void;
  moveInQueue: (from: number, to: number) => void;
  updateTrack: (t: Track) => void;
  /** Sleep timer (Phase 3): lives here so it survives any screen change. */
  sleep: SleepState | null;
  startSleepTimer: (mode: SleepMode) => void;
  cancelSleepTimer: () => void;
};

const PlayerCtx = createContext<Ctx | null>(null);
export const usePlayer = () => {
  const c = useContext(PlayerCtx);
  if (!c) throw new Error("PlayerProvider missing");
  return c;
};

function shuffled(n: number, first: number) {
  const rest = Array.from({ length: n }, (_, i) => i).filter((i) => i !== first);
  for (let i = rest.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [rest[i], rest[j]] = [rest[j], rest[i]];
  }
  return first >= 0 ? [first, ...rest] : rest;
}

const SAVE_KEY = "pmc_player_v1";

export function PlayerProvider({ prefs, children }: { prefs: Prefs; children: ReactNode }) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [st, setSt] = useState<State>({ queue: [], order: [], pos: 0, shuffle: false, repeat: "off" });
  const stRef = useRef(st);
  stRef.current = st;
  const prefsRef = useRef(prefs);
  prefsRef.current = prefs;
  const [playing, setPlaying] = useState(false);
  const [buffering, setBuffering] = useState(false);
  const [position, setPosition] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVol] = useState(1);
  const [error, setError] = useState<string | null>(null);
  const lastReport = useRef(0);
  const lastPosState = useRef(0);
  const pendingSeek = useRef<number | null>(null);
  const loadedId = useRef<string | null>(null);
  // One automatic retry per track for transient stream failures (network blip,
  // Telegram 5xx) — a real 401/404 still surfaces as an error immediately.
  const retryRef = useRef({ id: "", count: 0 });
  // Hidden media element that buffers the NEXT queue item while playing, so
  // switching tracks starts instantly instead of waiting for a cold fetch.
  const preloadRef = useRef<HTMLAudioElement | null>(null);
  const preloadedId = useRef<string | null>(null);
  // Sleep timer refs — single interval/raf, always cleared (no leaks/double-fire).
  const [sleep, setSleepState] = useState<SleepState | null>(null);
  const sleepRef = useRef<SleepState | null>(null);
  const sleepIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const fadeRafRef = useRef<number | null>(null);
  const finishingRef = useRef(false);

  const canSetVolume = useMemo(() => typeof navigator !== "undefined" && !/iPad|iPhone|iPod/.test(navigator.userAgent), []);
  const current = st.queue[st.order[st.pos]] ?? null;

  const commit = useCallback((next: State) => {
    stRef.current = next;
    setSt(next);
  }, []);

  /* ----- loading a track into the audio element ----- */
  const load = useCallback((track: Track | null, autoplay: boolean, seekTo = 0) => {
    const a = audioRef.current;
    if (!a) return;
    setError(null);
    if (!track) {
      a.removeAttribute("src");
      a.load();
      loadedId.current = null;
      setPlaying(false);
      return;
    }
    loadedId.current = track.id;
    pendingSeek.current = seekTo > 0 ? seekTo : null;
    a.src = streamUrl(track.id, prefsRef.current.quality);
    setPosition(seekTo);
    setDuration(track.durationSec);
    if (autoplay) {
      a.play().catch(() => setPlaying(false));
      void api("/api/playback", { method: "POST", body: { trackId: track.id, event: "start", positionSec: seekTo } }).catch(() => undefined);
    }
  }, []);

  const goTo = useCallback(
    (pos: number, autoplay = true) => {
      retryRef.current = { id: "", count: 0 }; // fresh navigation → fresh retry budget
      const s = stRef.current;
      commit({ ...s, pos });
      load(s.queue[s.order[pos]] ?? null, autoplay);
    },
    [commit, load],
  );

  const playQueue = useCallback<Ctx["playQueue"]>(
    (tracks, start = 0, opts) => {
      if (!tracks.length) return;
      retryRef.current = { id: "", count: 0 };
      const shuffle = opts?.shuffle ?? stRef.current.shuffle;
      const first = Math.min(Math.max(start, 0), tracks.length - 1);
      const order = shuffle ? shuffled(tracks.length, opts?.shuffle ? Math.floor(Math.random() * tracks.length) : first) : tracks.map((_, i) => i);
      const pos = shuffle ? 0 : first;
      commit({ queue: tracks, order, pos, shuffle, repeat: stRef.current.repeat });
      load(tracks[order[pos]], true, opts?.seek ?? 0);
    },
    [commit, load],
  );

  const next = useCallback(() => {
    const s = stRef.current;
    if (!s.queue.length) return;
    if (s.pos + 1 < s.order.length) goTo(s.pos + 1);
    else if (s.repeat === "all") goTo(0);
    else {
      audioRef.current?.pause();
      setPlaying(false);
    }
  }, [goTo]);

  const prev = useCallback(() => {
    const a = audioRef.current;
    const s = stRef.current;
    if (a && a.currentTime > 3) {
      a.currentTime = 0;
      return;
    }
    if (s.pos > 0) goTo(s.pos - 1);
    else if (s.repeat === "all") goTo(s.order.length - 1);
    else if (a) a.currentTime = 0;
  }, [goTo]);

  const toggle = useCallback(() => {
    const a = audioRef.current;
    if (!a) return;
    const cur = stRef.current.queue[stRef.current.order[stRef.current.pos]];
    if (!cur) return;
    if (loadedId.current !== cur.id || !a.src) {
      load(cur, true, pendingSeek.current ?? position);
      return;
    }
    if (a.paused) a.play().catch(() => setPlaying(false));
    else a.pause();
  }, [load, position]);

  const seek = useCallback((t: number) => {
    const a = audioRef.current;
    if (!a) return;
    a.currentTime = t;
    setPosition(t);
  }, []);

  const volRef = useRef(1); // mirrors `volume`, readable from timer callbacks
  const setVolume = useCallback((v: number) => {
    volRef.current = v;
    setVol(v);
    if (audioRef.current) audioRef.current.volume = v;
  }, []);

  /* ---------------------------- sleep timer ---------------------------- */
  const clearSleepInterval = useCallback(() => {
    if (sleepIntervalRef.current) {
      clearInterval(sleepIntervalRef.current);
      sleepIntervalRef.current = null;
    }
  }, []);

  /** Fade the audio out over `ms`, pause, then restore the pre-fade volume. */
  const fadeOutAndPause = useCallback(async (ms = 2500) => {
    const a = audioRef.current;
    setSleepState(null);
    sleepRef.current = null;
    clearSleepInterval();
    if (!a) return;
    const from = a.volume;
    const t0 = performance.now();
    await new Promise<void>((resolve) => {
      const step = (t: number) => {
        const k = Math.min(1, (t - t0) / ms);
        a.volume = Math.max(0, from * (1 - k));
        if (k < 1 && !a.paused) {
          fadeRafRef.current = requestAnimationFrame(step);
        } else {
          fadeRafRef.current = null;
          resolve();
        }
      };
      fadeRafRef.current = requestAnimationFrame(step);
    });
    a.pause();
    a.volume = from; // reset volume, as specified
    volRef.current = from;
    setVol(from);
  }, [clearSleepInterval]);

  /** Finish the sleep timer exactly once (interval + expiry race safe). */
  const finishSleep = useCallback(() => {
    if (finishingRef.current) return;
    finishingRef.current = true;
    void fadeOutAndPause().finally(() => {
      finishingRef.current = false;
      haptic("medium");
    });
  }, [fadeOutAndPause]);

  const startSleepTimer = useCallback(
    (mode: SleepMode) => {
      clearSleepInterval();
      if (fadeRafRef.current) {
        cancelAnimationFrame(fadeRafRef.current);
        fadeRafRef.current = null;
      }
      const state = startSleep(mode, Date.now());
      sleepRef.current = state;
      setSleepState(state);
      haptic("selection");
      if (state.endsAt != null) {
        // Single shared ticker: checks expiry, survives screen changes.
        sleepIntervalRef.current = setInterval(() => {
          if (sleepExpired(sleepRef.current, Date.now())) finishSleep();
        }, 500);
      }
    },
    [clearSleepInterval, finishSleep],
  );

  const cancelSleepTimer = useCallback(() => {
    if (fadeRafRef.current) {
      cancelAnimationFrame(fadeRafRef.current);
      fadeRafRef.current = null;
      const a = audioRef.current;
      if (a) {
        a.volume = volRef.current; // abort an in-flight fade cleanly
      }
    }
    clearSleepInterval();
    sleepRef.current = null;
    setSleepState(null);
    haptic("selection");
  }, [clearSleepInterval]);

  // Re-check on foreground (background tabs throttle intervals).
  useEffect(() => {
    const onVis = () => {
      if (!document.hidden && sleepRef.current && sleepExpired(sleepRef.current, Date.now())) finishSleep();
    };
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, [finishSleep]);

  // Cleanup everything on unmount — no leaked intervals/frames.
  useEffect(
    () => () => {
      clearSleepInterval();
      if (fadeRafRef.current) cancelAnimationFrame(fadeRafRef.current);
    },
    [clearSleepInterval],
  );

  const toggleShuffle = useCallback(() => {
    const s = stRef.current;
    const curIdx = s.order[s.pos];
    if (!s.shuffle) commit({ ...s, shuffle: true, order: shuffled(s.queue.length, curIdx ?? -1), pos: 0 });
    else commit({ ...s, shuffle: false, order: s.queue.map((_, i) => i), pos: Math.max(0, curIdx ?? 0) });
  }, [commit]);

  const cycleRepeat = useCallback(() => {
    const s = stRef.current;
    commit({ ...s, repeat: s.repeat === "off" ? "all" : s.repeat === "all" ? "one" : "off" });
  }, [commit]);

  const rebuild = useCallback(
    (queue: Track[], curTrackId: string | null, shuffle: boolean, repeat: Repeat, orderHint?: string[]) => {
      // keep play order stable using track ids
      const idxById = new Map(queue.map((t, i) => [t.id, i]));
      let order: number[];
      if (orderHint) order = orderHint.map((id) => idxById.get(id)).filter((x): x is number => x !== undefined);
      else order = queue.map((_, i) => i);
      const pos = Math.max(0, curTrackId ? order.findIndex((i) => queue[i].id === curTrackId) : 0);
      commit({ queue, order, pos, shuffle, repeat });
    },
    [commit],
  );

  const playNext = useCallback(
    (t: Track) => {
      const s = stRef.current;
      if (!s.queue.length) return playQueue([t], 0);
      const cur = s.queue[s.order[s.pos]]?.id ?? null;
      const ids = s.order.map((i) => s.queue[i].id).filter((id) => id !== t.id);
      const queue = s.queue.filter((x) => x.id !== t.id).concat(t);
      const at = Math.max(0, ids.indexOf(cur ?? "")) + 1;
      ids.splice(at, 0, t.id);
      rebuild(queue, cur, s.shuffle, s.repeat, ids);
    },
    [playQueue, rebuild],
  );

  const addToQueue = useCallback(
    (t: Track) => {
      const s = stRef.current;
      if (!s.queue.length) return playQueue([t], 0);
      if (s.queue.some((x) => x.id === t.id)) return;
      const cur = s.queue[s.order[s.pos]]?.id ?? null;
      const ids = [...s.order.map((i) => s.queue[i].id), t.id];
      rebuild([...s.queue, t], cur, s.shuffle, s.repeat, ids);
    },
    [playQueue, rebuild],
  );

  const removeFromQueue = useCallback(
    (qi: number) => {
      // qi is an index within the PLAY ORDER (what the queue sheet shows)
      const s = stRef.current;
      const id = s.queue[s.order[qi]]?.id;
      if (!id || qi === s.pos) return;
      const cur = s.queue[s.order[s.pos]]?.id ?? null;
      const ids = s.order.map((i) => s.queue[i].id).filter((x) => x !== id);
      rebuild(s.queue.filter((t) => t.id !== id), cur, s.shuffle, s.repeat, ids);
    },
    [rebuild],
  );

  const moveInQueue = useCallback(
    (from: number, to: number) => {
      const s = stRef.current;
      if (to < 0 || to >= s.order.length) return;
      const cur = s.queue[s.order[s.pos]]?.id ?? null;
      const ids = s.order.map((i) => s.queue[i].id);
      const [m] = ids.splice(from, 1);
      ids.splice(to, 0, m);
      rebuild(s.queue, cur, s.shuffle, s.repeat, ids);
    },
    [rebuild],
  );

  const jumpTo = useCallback((qi: number) => goTo(qi), [goTo]);

  const updateTrack = useCallback(
    (t: Track) => {
      const s = stRef.current;
      if (!s.queue.some((x) => x.id === t.id)) return;
      commit({ ...s, queue: s.queue.map((x) => (x.id === t.id ? t : x)) });
    },
    [commit],
  );

  /* ----- audio element events ----- */
  useEffect(() => {
    const a = audioRef.current;
    if (!a) return;
    const report = (event: "progress" | "end") => {
      const id = loadedId.current;
      if (id) void api("/api/playback", { method: "POST", body: { trackId: id, event, positionSec: a.currentTime } }).catch(() => undefined);
    };
    const on = {
      play: () => setPlaying(true),
      pause: () => {
        setPlaying(false);
        report("progress");
      },
      waiting: () => setBuffering(true),
      playing: () => {
        setBuffering(false);
        setError(null);
        retryRef.current = { id: "", count: 0 }; // healthy → restore retry budget
      },
      canplay: () => setBuffering(false),
      loadedmetadata: () => {
        if (Number.isFinite(a.duration)) setDuration(a.duration);
        if (pendingSeek.current != null) {
          a.currentTime = pendingSeek.current;
          pendingSeek.current = null;
        }
      },
      timeupdate: () => {
        setPosition(a.currentTime);
        const now = Date.now();
        if (now - lastReport.current > 15000 && !a.paused) {
          lastReport.current = now;
          report("progress");
        }
        // Sleep timer (end of track): begin the smooth fade over the last ~3s.
        if (sleepRef.current?.mode.kind === "eot" && !finishingRef.current && Number.isFinite(a.duration) && a.duration > 0 && a.duration - a.currentTime <= 3) {
          finishSleep();
        }
        if ("mediaSession" in navigator && Number.isFinite(a.duration) && a.duration > 0 && now - lastPosState.current > 2000) {
          lastPosState.current = now;
          try {
            navigator.mediaSession.setPositionState({ duration: a.duration, position: Math.min(a.currentTime, a.duration), playbackRate: a.playbackRate });
          } catch {
            /* unsupported */
          }
        }
      },
      ended: () => {
        report("end");
        // Sleep timer "End of track": stop here — no autoplay, no repeat-one.
        if (sleepRef.current?.mode.kind === "eot") {
          finishSleep();
          return;
        }
        const s = stRef.current;
        if (s.repeat === "one") {
          a.currentTime = 0;
          a.play().catch(() => undefined);
        } else if (!prefsRef.current.autoplayNext && s.repeat !== "all") {
          setPlaying(false);
        } else next();
      },
      error: async () => {
        setBuffering(false);
        setPlaying(false);
        const id = loadedId.current;
        const media = audioRef.current;
        let detail = "This track could not be loaded.";
        if (id) {
          // One automatic retry for transient failures (network blip, Telegram
          // 5xx). Definitive errors (401 session, 404 gone) still show detail.
          const transientRetry = () => {
            if (retryRef.current.id !== id) retryRef.current = { id, count: 0 };
            if (retryRef.current.count >= 1) return false;
            retryRef.current.count++;
            console.warn(`[player] transient stream error track=${id} — retry ${retryRef.current.count}/1`);
            setTimeout(() => {
              if (loadedId.current !== id) return;
              const s = stRef.current;
              const cur = s.queue[s.order[s.pos]] ?? null;
              if (cur?.id === id) load(cur, true, media?.currentTime ?? 0);
            }, 900);
            return true;
          };
          try {
            const r = await fetch(streamUrl(id, prefsRef.current.quality), { headers: { range: "bytes=0-0" } });
            if (r.ok) {
              if (transientRetry()) return; // stream endpoint healthy → media error was a blip
            } else {
              const j = (await r.json().catch(() => null)) as { error?: string; detail?: string; recovery?: string } | null;
              const status = r.status;
              if (status >= 500 && transientRetry()) return;
              detail =
                status === 401
                  ? "Session expired — reopen the app to sign in again."
                  : status === 404
                    ? j?.detail || "Not available in storage right now — check Backup status in Settings and run recovery."
                    : status === 502
                      ? `Telegram storage did not return the file. ${j?.recovery ?? ""}`
                      : j?.detail || detail;
            }
          } catch {
            if (transientRetry()) return;
            detail = "Network error while loading audio.";
          }
        }
        setError(detail);
      },
    } as const;
    for (const [k, v] of Object.entries(on)) a.addEventListener(k, v as EventListener);
    const onHide = () => report("progress");
    window.addEventListener("pagehide", onHide);
    return () => {
      for (const [k, v] of Object.entries(on)) a.removeEventListener(k, v as EventListener);
      window.removeEventListener("pagehide", onHide);
    };
  }, [next, load, finishSleep]);

  /* ----- preload the NEXT track while playing → instant track switches -----
     The hidden element buffers ahead over the same stream URL (cached briefly
     by the browser), so `next()` starts from warm bytes instead of a cold
     Range request + Telegram round-trip. Best-effort only. */
  useEffect(() => {
    if (typeof Audio === "undefined" || !playing || !current) return;
    const s = stRef.current;
    const nextIdx =
      s.pos + 1 < s.order.length ? s.order[s.pos + 1] : s.repeat === "all" && s.order.length ? s.order[0] : -1;
    const nxt = nextIdx >= 0 ? s.queue[nextIdx] : null;
    if (!nxt || nxt.id === loadedId.current || preloadedId.current === nxt.id) return;
    try {
      const a = preloadRef.current ?? new Audio();
      preloadRef.current = a;
      a.preload = "auto";
      a.muted = true;
      a.src = streamUrl(nxt.id, prefsRef.current.quality);
      preloadedId.current = nxt.id;
    } catch {
      /* preload is a nicety — never break playback for it */
    }
  }, [current, playing, st.pos, st.order, prefs.quality]);

  useEffect(
    () => () => {
      const a = preloadRef.current;
      if (a) {
        a.pause();
        a.removeAttribute("src");
        a.load();
      }
    },
    [],
  );

  /* ----- persistence / continuation ----- */
  useEffect(() => {
    try {
      const raw = localStorage.getItem(SAVE_KEY);
      if (!raw || !prefsRef.current.resume) return;
      const d = JSON.parse(raw) as { queue: Track[]; order: number[]; pos: number; shuffle: boolean; repeat: Repeat; position: number };
      if (!d.queue?.length) return;
      commit({ queue: d.queue, order: d.order, pos: d.pos, shuffle: d.shuffle, repeat: d.repeat });
      const t = d.queue[d.order[d.pos]];
      if (t) {
        loadedId.current = null;
        pendingSeek.current = d.position;
        setPosition(d.position);
        setDuration(t.durationSec);
      }
    } catch {
      /* ignore */
    }
  }, [commit]);

  useEffect(() => {
    const t = setTimeout(() => {
      try {
        const compact = { ...st, queue: st.queue.slice(0, 300) };
        if (st.queue.length > 300) return;
        localStorage.setItem(SAVE_KEY, JSON.stringify({ ...compact, position }));
      } catch {
        /* quota */
      }
    }, 1500);
    return () => clearTimeout(t);
  }, [st, position]);

  /* ----- Media Session (lock screen / Control Center / AirPods) ----- */
  useEffect(() => {
    if (!("mediaSession" in navigator)) return;
    const ms = navigator.mediaSession;
    if (!current) {
      ms.metadata = null;
      return;
    }
    const art = current.hasArtwork ? new URL(artworkUrl(current.id), location.href).toString() : null;
    ms.metadata = new MediaMetadata({
      title: current.title,
      artist: current.artist,
      album: current.album,
      artwork: art ? [{ src: art, sizes: "512x512", type: "image/jpeg" }] : [],
    });
  }, [current]);

  useEffect(() => {
    if (!("mediaSession" in navigator)) return;
    const ms = navigator.mediaSession;
    ms.playbackState = playing ? "playing" : "paused";
  }, [playing]);

  useEffect(() => {
    if (!("mediaSession" in navigator)) return;
    const ms = navigator.mediaSession;
    const set = (a: MediaSessionAction, h: MediaSessionActionHandler | null) => {
      try {
        ms.setActionHandler(a, h);
      } catch {
        /* unsupported action */
      }
    };
    set("play", () => audioRef.current?.play().catch(() => undefined));
    set("pause", () => audioRef.current?.pause());
    set("previoustrack", prev);
    set("nexttrack", next);
    set("seekto", (d) => {
      if (d.seekTime != null) seek(d.seekTime);
    });
    set("seekbackward", (d) => seek(Math.max(0, (audioRef.current?.currentTime ?? 0) - (d.seekOffset ?? 10))));
    set("seekforward", (d) => seek((audioRef.current?.currentTime ?? 0) + (d.seekOffset ?? 10)));
  }, [next, prev, seek]);

  const value: Ctx = {
    current,
    queue: st.queue,
    upcoming: st.order.map((i) => st.queue[i]),
    index: st.pos,
    playing,
    buffering,
    position,
    duration: duration || current?.durationSec || 0,
    shuffle: st.shuffle,
    repeat: st.repeat,
    volume,
    canSetVolume,
    error,
    playQueue,
    toggle,
    next,
    prev,
    seek,
    setVolume,
    toggleShuffle,
    cycleRepeat,
    playNext,
    addToQueue,
    removeFromQueue,
    jumpTo,
    moveInQueue,
    updateTrack,
    sleep,
    startSleepTimer,
    cancelSleepTimer,
  };

  return (
    <PlayerCtx.Provider value={value}>
      <audio ref={audioRef} preload="auto" playsInline />
      {children}
    </PlayerCtx.Provider>
  );
}
