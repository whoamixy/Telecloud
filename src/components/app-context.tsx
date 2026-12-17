"use client";
import { createContext, useContext } from "react";
import type { Prefs, Track } from "@/services/api";

export type Detail =
  | { kind: "album"; album: string; artist: string }
  | { kind: "artist"; artist: string }
  | { kind: "playlist"; id: number; name: string };

export type Tab = "home" | "browse" | "library" | "search" | "playlists" | "settings";

/** Library view modes (Playlists now lives inside Library as a mode). */
export type LibraryMode = "songs" | "albums" | "artists" | "recent" | "played" | "favorites" | "playlists";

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
  /** Jump to the Library with a specific mode (used by Browse "See All"). */
  browseLibrary: (mode: LibraryMode) => void;
  /** Close the Settings screen, returning to the tab it was opened from. */
  settingsBack: () => void;
  revision: number; // bumps when library data changes (favorites, playlists)
  bump: () => void;
};

export const AppContext = createContext<AppCtx | null>(null);
export const useApp = () => {
  const c = useContext(AppContext);
  if (!c) throw new Error("AppContext missing");
  return c;
};
