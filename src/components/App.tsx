"use client";
import { AnimatePresence, motion } from "framer-motion";
import { useCallback, useEffect, useMemo, useState } from "react";
import { AppContext, type Detail, type Tab } from "./app-context";
import { FullPlayer, MiniPlayer, QueueSheet } from "./Player";
import { TrackSheet } from "./TrackSheet";
import { I } from "./ui";
import Home from "@/views/Home";
import Library from "@/views/Library";
import Search from "@/views/Search";
import Playlists from "@/views/Playlists";
import Settings from "@/views/Settings";
import DetailView from "@/views/Detail";
import { PlayerProvider } from "@/player/PlayerProvider";
import { api, loadToken, setToken, setUnauthorizedHandler, type Prefs, type Track } from "@/services/api";

type TgWebApp = {
  initData: string;
  ready: () => void;
  expand: () => void;
  disableVerticalSwipes?: () => void;
  setHeaderColor?: (c: string) => void;
  setBackgroundColor?: (c: string) => void;
  setBottomBarColor?: (c: string) => void;
};
declare global {
  interface Window {
    Telegram?: { WebApp?: TgWebApp };
  }
}

const DEFAULT_PREFS: Prefs = { quality: "high", autoplayNext: true, resume: true, theme: "obsidian" };

const NAV: { id: Tab; label: string; icon: (p: { width?: number; height?: number }) => React.ReactNode }[] = [
  { id: "home", label: "Home", icon: (p) => <I.Home {...p} /> },
  { id: "library", label: "Library", icon: (p) => <I.Library {...p} /> },
  { id: "search", label: "Search", icon: (p) => <I.Search {...p} /> },
  { id: "playlists", label: "Playlists", icon: (p) => <I.Playlist {...p} /> },
  { id: "settings", label: "Settings", icon: (p) => <I.Settings {...p} /> },
];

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
        <div className="mx-auto mb-7 grid h-20 w-20 place-items-center rounded-full text-[var(--gold)] ring-1 ring-[var(--gold)]/40">
          {state === "loading" ? <div className="h-6 w-6 animate-spin rounded-full border border-white/10 border-t-[var(--gold)]" /> : <I.Shield width={30} height={30} />}
        </div>
        {t && <h1 className="font-serif text-[28px] text-[var(--ink)]">{t}</h1>}
        {d && <p className="mx-auto mt-3 max-w-xs text-[14.5px] leading-relaxed text-[var(--mute)]">{d}</p>}
      </div>
    </div>
  );
}

export default function App() {
  const [auth, setAuth] = useState<AuthState>("loading");
  const [prefs, setPrefsState] = useState<Prefs>(DEFAULT_PREFS);

  useEffect(() => {
    const wa = window.Telegram?.WebApp;
    try {
      wa?.ready();
      wa?.expand();
      wa?.disableVerticalSwipes?.();
      wa?.setHeaderColor?.("#050505");
      wa?.setBackgroundColor?.("#050505");
      wa?.setBottomBarColor?.("#0b0b0c");
    } catch {
      /* older clients */
    }
    setUnauthorizedHandler(() => setAuth((a) => (a === "ok" ? "locked" : a)));
    (async () => {
      try {
        if (wa?.initData) {
          const r = await fetch("/api/auth/telegram", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ initData: wa.initData }) });
          if (r.ok) setToken(((await r.json()) as { token: string }).token);
          else {
            const j = (await r.json().catch(() => ({}))) as { error?: string };
            return setAuth(j.error === "not_owner" ? "denied" : j.error === "server_not_configured" ? "unconfigured" : "locked");
          }
        } else {
          const t = loadToken();
          const s = (await (await fetch("/api/auth/session", { headers: t ? { authorization: `Bearer ${t}` } : {} })).json()) as { authenticated: boolean; devAuthAvailable: boolean; configured: boolean };
          if (!s.authenticated) {
            if (s.devAuthAvailable) {
              const r = await fetch("/api/auth/telegram", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ dev: true }) });
              if (!r.ok) return setAuth("locked");
              setToken(((await r.json()) as { token: string }).token);
            } else return setAuth(s.configured ? "locked" : "unconfigured");
          }
        }
        const s = await api<{ prefs: Prefs }>("/api/settings");
        setPrefsState({ ...DEFAULT_PREFS, ...s.prefs });
        setAuth("ok");
      } catch {
        setAuth("locked");
      }
    })();
  }, []);

  useEffect(() => {
    document.documentElement.dataset.theme = prefs.theme;
  }, [prefs.theme]);

  if (auth !== "ok") return <Gate state={auth} />;
  return (
    <PlayerProvider prefs={prefs}>
      <Shell prefs={prefs} setPrefsState={setPrefsState} />
    </PlayerProvider>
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
    setDetail(null);
    setTabState(t);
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
      revision,
      bump: () => setRevision((r) => r + 1),
    }),
    [prefs, setPrefs, toast, tab, setTab, revision],
  );

  const view = detail ? (
    <DetailView key={JSON.stringify(detail)} detail={detail} />
  ) : tab === "home" ? (
    <Home />
  ) : tab === "library" ? (
    <Library />
  ) : tab === "search" ? (
    <Search />
  ) : tab === "playlists" ? (
    <Playlists />
  ) : (
    <Settings />
  );

  return (
    <AppContext.Provider value={ctx}>
      <main className="mx-auto min-h-dvh max-w-xl pb-[calc(env(safe-area-inset-bottom)+150px)]">
        <AnimatePresence mode="wait" initial={false}>
          <motion.div key={detail ? `d-${JSON.stringify(detail)}` : tab} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.16 }}>
            {view}
          </motion.div>
        </AnimatePresence>
      </main>

      <MiniPlayer onOpen={() => setPlayerOpen(true)} />

      <nav className="fixed inset-x-0 bottom-0 z-30 border-t border-white/[0.06] bg-[var(--nav)]/92 backdrop-blur-xl" style={{ paddingBottom: "env(safe-area-inset-bottom)" }}>
        <div className="mx-auto flex max-w-xl">
          {NAV.map((n) => {
            const active = tab === n.id;
            return (
              <button key={n.id} onClick={() => setTab(n.id)} aria-label={n.label} aria-current={active} className={`flex flex-1 flex-col items-center gap-1 pb-2 pt-2.5 transition-colors ${active ? "text-[var(--gold)]" : "text-[var(--mute)]"}`}>
                {n.icon({ width: 23, height: 23 })}
                <span className="text-[10.5px] tracking-[0.06em]">{n.label}</span>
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
            <div className="max-w-sm rounded-full bg-[#1d1d20] px-5 py-2.5 text-center text-[13.5px] text-[var(--ink)] ring-1 ring-[var(--gold)]/30">{toastMsg}</div>
          </motion.div>
        )}
      </AnimatePresence>
    </AppContext.Provider>
  );
}
