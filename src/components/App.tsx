"use client";
import { AnimatePresence, motion, MotionConfig } from "framer-motion";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AppContext, type Detail, type LibraryMode, type Tab } from "./app-context";
import { FullPlayer, MiniPlayer, QueueSheet } from "./Player";
import { TrackSheet } from "./TrackSheet";
import { I } from "./ui";
import Home from "@/views/Home";
import Browse from "@/views/Browse";
import Library from "@/views/Library";
import Search from "@/views/Search";
import Settings from "@/views/Settings";
import DetailView from "@/views/Detail";
import { PlayerProvider } from "@/player/PlayerProvider";
import { haptic } from "@/lib/haptics";
import { api, loadToken, setToken, setUnauthorizedHandler, type Prefs, type Track } from "@/services/api";

type TgWebApp = {
  initData: string;
  ready: () => void;
  expand: () => void;
  disableVerticalSwipes?: () => void;
  setHeaderColor?: (c: string) => void;
  setBackgroundColor?: (c: string) => void;
  setBottomBarColor?: (c: string) => void;
  themeParams?: { is_dark?: boolean; bg_color?: string; text_color?: string; accent_text_color?: string };
  HapticFeedback?: unknown;
  onEvent?: (event: string, cb: () => void) => void;
  offEvent?: (event: string, cb: () => void) => void;
};
declare global {
  interface Window {
    Telegram?: { WebApp?: TgWebApp };
  }
}

const DEFAULT_PREFS: Prefs = { quality: "high", autoplayNext: true, resume: true, theme: "auto" };

/** Apple Music-style 4-tab bar mapped to the existing sections. */
const NAV: { id: Tab; label: string; icon: (p: { width?: number; height?: number }) => React.ReactNode }[] = [
  { id: "home", label: "Listen Now", icon: (p) => <I.ListenNow {...p} /> },
  { id: "browse", label: "Browse", icon: (p) => <I.Browse {...p} /> },
  { id: "library", label: "Library", icon: (p) => <I.Library {...p} /> },
  { id: "search", label: "Search", icon: (p) => <I.Search {...p} /> },
];

const COMPACT_TITLE: Record<Tab, string> = {
  home: "Listen Now",
  browse: "Browse",
  library: "Library",
  search: "Search",
  playlists: "Playlists",
  settings: "Settings",
};

type AuthState = "loading" | "ok" | "locked" | "denied" | "unconfigured";

function Gate({ state }: { state: AuthState }) {
  const copy: Record<string, [string, string]> = {
    loading: ["", ""],
    locked: ["Private library", "Open this app from your bot inside Telegram to unlock your music."],
    denied: ["Private library", "This Personal Music Cloud belongs to a different Telegram account."],
    unconfigured: ["Setup required", "The server has no bot token or owner ID yet. Follow the README to finish configuration."],
  };
  const [t, d] = copy[state];
  return (
    <div className="grid min-h-dvh place-items-center px-8 text-center">
      <div>
        <div className="mx-auto mb-7 grid h-20 w-20 place-items-center rounded-full bg-[var(--fill)] text-[var(--accent)]">
          {state === "loading" ? <div className="h-6 w-6 animate-spin rounded-full border-2 border-[var(--fill-strong)] border-t-[var(--accent)]" /> : <I.Shield width={30} height={30} />}
        </div>
        {t && <h1 className="text-[26px] font-bold tracking-tight text-[var(--ink)]">{t}</h1>}
        {d && <p className="mx-auto mt-3 max-w-xs text-[14.5px] leading-relaxed text-[var(--mute)]">{d}</p>}
      </div>
    </div>
  );
}

/** Resolve the theme preference: auto → Telegram theme → OS preference. */
function resolveTheme(pref: Prefs["theme"]): "light" | "obsidian" | "graphite" {
  if (pref !== "auto") return pref;
  const tgDark = window.Telegram?.WebApp?.themeParams?.is_dark;
  if (typeof tgDark === "boolean") return tgDark ? "obsidian" : "light";
  return typeof window !== "undefined" && window.matchMedia?.("(prefers-color-scheme: dark)").matches ? "obsidian" : "light";
}

export default function App() {
  const [auth, setAuth] = useState<AuthState>("loading");
  const [prefs, setPrefsState] = useState<Prefs>(DEFAULT_PREFS);

  useEffect(() => {
    setUnauthorizedHandler(() => setAuth((a) => (a === "ok" ? "locked" : a)));
    let cancelled = false;
    let run = 0; // supersedes stale attempts (script arriving late, retries)
    let settled = false; // a terminal auth state has been reached
    // Diagnostics only — never log initData, tokens or cookies.
    const log = (m: string) => console.info(`[auth] ${m}`);

    const boot = () => {
      try {
        const wa = window.Telegram?.WebApp;
        wa?.ready();
        wa?.expand();
        wa?.disableVerticalSwipes?.();
      } catch {
        /* older clients */
      }
    };
    boot();

    // telegram-web-app.js is injected by the Next runtime AFTER hydration, so on
    // a slow or blocked telegram.org `window.Telegram` (and therefore initData)
    // can be missing for a moment. Wait for the script — bounded — instead of
    // locking the owner out of their own library on first open inside Telegram.
    // Returns null when superseded, "" when there is genuinely no initData.
    const readInitData = async (id: number, timeoutMs: number): Promise<string | null> => {
      const t0 = Date.now();
      for (;;) {
        if (cancelled || id !== run) return null;
        const d = window.Telegram?.WebApp?.initData;
        if (d) return d;
        if (window.Telegram?.WebApp) return ""; // script ran: opened outside Telegram
        if (Date.now() - t0 >= timeoutMs) return ""; // script never arrived
        await new Promise((r) => setTimeout(r, 150));
      }
    };

    const attempt = async (waitMs: number) => {
      const id = ++run;
      try {
        const initData = await readInitData(id, waitMs);
        if (initData === null || cancelled || id !== run || settled) return;
        if (initData) {
          log("initData present → server validation");
          const r = await fetch("/api/auth/telegram", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ initData }) });
          if (r.ok) {
            setToken(((await r.json()) as { token: string }).token);
            log("initData accepted");
          } else {
            const j = (await r.json().catch(() => ({}))) as { error?: string };
            log(`initData rejected: ${j.error ?? `HTTP ${r.status}`}`);
            settled = true;
            return setAuth(j.error === "not_owner" ? "denied" : j.error === "server_not_configured" ? "unconfigured" : "locked");
          }
        } else {
          log("initData unavailable → session fallback");
          const t = loadToken();
          const s = (await (await fetch("/api/auth/session", { headers: t ? { authorization: `Bearer ${t}` } : {} })).json()) as { authenticated: boolean; devAuthAvailable: boolean; configured: boolean };
          log(`session authenticated=${s.authenticated} configured=${s.configured}`);
          if (!s.authenticated) {
            if (s.devAuthAvailable) {
              const r = await fetch("/api/auth/telegram", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ dev: true }) });
              if (!r.ok) {
                settled = true;
                log("dev auth failed");
                return setAuth("locked");
              }
              setToken(((await r.json()) as { token: string }).token);
            } else {
              settled = true;
              log(`→ ${s.configured ? "locked" : "unconfigured"}`);
              return setAuth(s.configured ? "locked" : "unconfigured");
            }
          }
        }
        if (cancelled || id !== run || settled) return;
        const s = await api<{ prefs: Prefs }>("/api/settings");
        if (cancelled || id !== run || settled) return;
        setPrefsState({ ...DEFAULT_PREFS, ...s.prefs });
        settled = true;
        setAuth("ok");
        log("ready");
      } catch (e) {
        // Transient network failure: show locked but leave `settled` false so the
        // delayed retry below can recover instead of failing silently forever.
        if (!cancelled && id === run && !settled) {
          log(`attempt failed: ${(e as Error).message}`);
          setAuth("locked");
        }
      }
    };

    void attempt(3000);
    // One delayed re-check: covers a telegram script that arrives after the
    // first bounded wait, or a single transient network error.
    const retry = setTimeout(() => {
      if (!cancelled && !settled) void attempt(0);
    }, 4500);
    // Bonus trigger if the client fires this event when the script is ready.
    const onReady = () => {
      if (!cancelled && !settled) {
        boot();
        void attempt(1500);
      }
    };
    window.addEventListener("telegramWebAppReady", onReady);
    return () => {
      cancelled = true;
      clearTimeout(retry);
      window.removeEventListener("telegramWebAppReady", onReady);
    };
  }, []);

  // Theme: follow Telegram / prefers-color-scheme when set to "auto".
  useEffect(() => {
    const apply = () => {
      const resolved = resolveTheme(prefs.theme);
      document.documentElement.dataset.theme = resolved;
      const dark = resolved !== "light";
      try {
        const wa = window.Telegram?.WebApp;
        const c = dark ? "#000000" : "#ffffff";
        wa?.setHeaderColor?.(c);
        wa?.setBackgroundColor?.(c);
        wa?.setBottomBarColor?.(c);
      } catch {
        /* older clients */
      }
    };
    apply();
    const mq = window.matchMedia?.("(prefers-color-scheme: dark)");
    mq?.addEventListener?.("change", apply);
    const wa = window.Telegram?.WebApp;
    wa?.onEvent?.("themeChanged", apply);
    return () => {
      mq?.removeEventListener?.("change", apply);
      wa?.offEvent?.("themeChanged", apply);
    };
  }, [prefs.theme]);

  if (auth !== "ok") return <Gate state={auth} />;
  return (
    <MotionConfig reducedMotion="user">
      <PlayerProvider prefs={prefs}>
        <Shell prefs={prefs} setPrefsState={setPrefsState} />
      </PlayerProvider>
    </MotionConfig>
  );
}

function Shell({ prefs, setPrefsState }: { prefs: Prefs; setPrefsState: (p: Prefs) => void }) {
  const [tab, setTabState] = useState<Tab>("home");
  const [detail, setDetail] = useState<Detail | null>(null);
  const [sheetTrack, setSheetTrack] = useState<Track | null>(null);
  const [playerOpen, setPlayerOpen] = useState(false);
  const [queueOpen, setQueueOpen] = useState(false);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [revision, setRevision] = useState(0);
  const [libraryMode, setLibraryMode] = useState<LibraryMode>("songs");
  const [scrolled, setScrolled] = useState(false);
  const prevTab = useRef<Tab>("home");

  // Collapsing large title: compact bar fades/slides in past 72px of scroll.
  useEffect(() => {
    let raf = 0;
    const onScroll = () => {
      if (raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        setScrolled(window.scrollY > 72);
      });
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    onScroll();
    return () => {
      window.removeEventListener("scroll", onScroll);
      if (raf) cancelAnimationFrame(raf);
    };
  }, []);

  const toast = useCallback((m: string) => {
    setToastMsg(m);
    setTimeout(() => setToastMsg((cur) => (cur === m ? null : cur)), 2600);
  }, []);

  const setPrefs = useCallback(
    async (patch: Partial<Prefs>) => {
      const next = { ...prefs, ...patch };
      setPrefsState(next);
      try {
        await api("/api/settings", { method: "PUT", body: patch });
      } catch (e) {
        setPrefsState(prefs);
        toast((e as Error).message);
      }
    },
    [prefs, setPrefsState, toast],
  );

  const setTab = useCallback((t: Tab) => {
    if (t === "settings" && tab !== "settings") prevTab.current = tab;
    haptic("selection");
    setDetail(null);
    setTabState(t);
    window.scrollTo({ top: 0 });
  }, [tab]);

  const browseLibrary = useCallback(
    (mode: LibraryMode) => {
      haptic("selection");
      setLibraryMode(mode);
      setDetail(null);
      setTabState("library");
      window.scrollTo({ top: 0 });
    },
    [],
  );

  const settingsBack = useCallback(() => {
    haptic("selection");
    setDetail(null);
    setTabState(prevTab.current === "settings" ? "home" : prevTab.current);
    window.scrollTo({ top: 0 });
  }, []);

  const ctx = useMemo(
    () => ({
      prefs,
      setPrefs,
      toast,
      openTrack: (t: Track) => setSheetTrack(t),
      openPlayer: () => setPlayerOpen(true),
      openQueue: () => setQueueOpen(true),
      open: (d: Detail) => {
        setDetail(d);
        window.scrollTo({ top: 0 });
      },
      back: () => setDetail(null),
      tab,
      setTab,
      browseLibrary,
      settingsBack,
      revision,
      bump: () => setRevision((r) => r + 1),
    }),
    [prefs, setPrefs, toast, tab, setTab, browseLibrary, settingsBack, revision],
  );

  const view = detail ? (
    <DetailView key={JSON.stringify(detail)} detail={detail} />
  ) : tab === "home" ? (
    <Home />
  ) : tab === "browse" ? (
    <Browse />
  ) : tab === "library" ? (
    <Library initialMode={libraryMode} onModeChange={setLibraryMode} />
  ) : tab === "search" ? (
    <Search />
  ) : tab === "playlists" ? (
    // Legacy route kept for safety; Playlists now lives inside Library.
    <Library initialMode="playlists" onModeChange={setLibraryMode} />
  ) : (
    <Settings />
  );

  const compactVisible = scrolled && !detail;
  const compactTitle = detail
    ? ""
    : tab === "home" || tab === "browse" || tab === "library" || tab === "search"
      ? COMPACT_TITLE[tab]
      : COMPACT_TITLE[tab];

  return (
    <AppContext.Provider value={ctx}>
      <main className="mx-auto min-h-dvh max-w-xl pb-[calc(env(safe-area-inset-bottom)+150px)]">
        {/* Collapsing compact title bar */}
        <div
          className={`collapsed-title pointer-events-none fixed inset-x-0 top-0 z-20 mx-auto max-w-xl ${compactVisible ? "translate-y-0 opacity-100" : "-translate-y-full opacity-0"}`}
          style={{ paddingTop: "env(safe-area-inset-top)", background: "var(--nav)", backdropFilter: "blur(20px)", WebkitBackdropFilter: "blur(20px)", borderBottom: "1px solid var(--sep)" }}
          aria-hidden={!compactVisible}
        >
          <div className="flex h-11 items-center justify-between px-5">
            <span className="truncate text-[17px] font-semibold tracking-tight text-[var(--ink)]">{compactTitle}</span>
            {tab !== "settings" && (
              <button
                onClick={() => setTab("settings")}
                aria-label="Settings"
                className="pointer-events-auto -mr-1 grid h-9 w-9 place-items-center rounded-full text-[var(--ink)] active:bg-[var(--fill)]"
              >
                <I.Gear width={21} height={21} />
              </button>
            )}
          </div>
        </div>

        <AnimatePresence mode="wait" initial={false}>
          <motion.div key={detail ? `d-${JSON.stringify(detail)}` : tab} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.16 }}>
            {view}
          </motion.div>
        </AnimatePresence>
      </main>

      <MiniPlayer onOpen={() => setPlayerOpen(true)} />

      <nav className="fixed inset-x-0 bottom-0 z-30 border-t border-[var(--sep)] bg-[var(--nav)] backdrop-blur-xl" style={{ paddingBottom: "env(safe-area-inset-bottom)" }}>
        <div className="mx-auto flex max-w-xl">
          {NAV.map((n) => {
            const active = tab === n.id;
            return (
              <button
                key={n.id}
                onClick={() => setTab(n.id)}
                aria-label={n.label}
                aria-current={active}
                className={`flex min-h-[52px] flex-1 flex-col items-center gap-[3px] pb-2 pt-2 transition-colors ${active ? "text-[var(--accent)]" : "text-[var(--mute)]"}`}
              >
                {n.icon({ width: 24, height: 24 })}
                <span className="text-[10px] font-medium tracking-[0.01em]">{n.label}</span>
              </button>
            );
          })}
        </div>
      </nav>

      <FullPlayer open={playerOpen} onClose={() => setPlayerOpen(false)} onQueue={() => setQueueOpen(true)} />
      <QueueSheet open={queueOpen} onClose={() => setQueueOpen(false)} />
      <TrackSheet track={sheetTrack} onClose={() => setSheetTrack(null)} />

      <AnimatePresence>
        {toastMsg && (
          <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="pointer-events-none fixed inset-x-0 z-[70] flex justify-center px-6" style={{ bottom: "calc(env(safe-area-inset-bottom) + 140px)" }}>
            <div className="max-w-sm rounded-full bg-[var(--ink)] px-5 py-2.5 text-center text-[13.5px] font-medium text-[var(--bg)] shadow-[var(--shadow)]">{toastMsg}</div>
          </motion.div>
        )}
      </AnimatePresence>
    </AppContext.Provider>
  );
}
