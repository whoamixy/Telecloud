"use client";
import { createContext, useContext } from "react";
import type { Prefs, Track } from "@/services/api";

export type Detail =
  | { kind: "album"; album: string; artist: string }
  | { kind: "artist"; artist: string }
  | { kind: "playlist"; id: number; name: string };

export type Tab = "home" | "library" | "search" | "playlists" | "settings";

export type AppCtx = {
  prefs: Prefs;
  setPrefs: (patch: Partial<Prefs>) => Promise<void>;
  toast: (msg: string) => void;
  openTrack: (t: Track) => void;
  openPlayer: () => void;
  openQueue: () => void;
  open: (d: Detail) => void;
  back: () => void;
  tab: Tab;
  setTab: (t: Tab) => void;
  revision: number; // bumps when library data changes (favorites, playlists)
  bump: () => void;
};

export const AppContext = createContext<AppCtx | null>(null);
export const useApp = () => {
  const c = useContext(AppContext);
  if (!c) throw new Error("AppContext missing");
  return c;
};
