export type Quality = "low" | "high" | "lossless" | "hifi";

export type Track = {
  id: string;
  title: string;
  artist: string;
  album: string;
  language?: string | null;
  trackNo: number | null;
  year: number | null;
  durationSec: number;
  hasArtwork: boolean;
  favorite: boolean;
  status: string;
  addedAt: string;
  lastPlayedAt: string | null;
  filename: string;
  source: string;
  sourceLossless: boolean;
};

export type Page<T> = { items: T[]; hasMore: boolean; total?: number };
export type Album = { album: string; artist: string; tracks: number; year?: number | null; coverTrackId: string | null; durationSec?: number };
export type Artist = { artist: string; tracks: number; albums: number; coverTrackId: string | null };
export type PlaylistSummary = { id: number; name: string; tracks: number; durationSec: number; covers: string[] };
export type Prefs = { quality: Quality; autoplayNext: boolean; resume: boolean; theme: "obsidian" | "graphite" | "light" | "auto" };

export type QualityRow = {
  quality: Quality;
  label: string;
  headline: string;
  state: "ready" | "original" | "available" | "processing" | "failed" | "missing";
  authenticity: string;
  note: string;
  sizeBytes: number;
  estimated: boolean;
  error: string | null;
};
export type TrackDetail = {
  track: Track;
  qualities: QualityRow[];
  original: { ext: string; sizeBytes: number; status: string; verifiedAt: string | null } | null;
  versions: { quality: string; ext: string; sizeBytes: number; status: string; authenticity: string; verifiedAt: string | null }[];
};

let token: string | null = null;
let onUnauthorized: (() => void) | null = null;

export function setToken(t: string | null) {
  token = t;
  try {
    if (t) sessionStorage.setItem("pmc_token", t);
    else sessionStorage.removeItem("pmc_token");
  } catch {
    /* private mode */
  }
}
export function loadToken() {
  if (token) return token;
  try {
    token = sessionStorage.getItem("pmc_token");
  } catch {
    token = null;
  }
  return token;
}
export function setUnauthorizedHandler(fn: () => void) {
  onUnauthorized = fn;
}

export class ApiError extends Error {
  constructor(
    public status: number,
    public body: { error?: string; detail?: string } | null,
  ) {
    super(body?.detail || body?.error || `HTTP ${status}`);
  }
}

export async function api<T>(path: string, init: { method?: string; body?: unknown; signal?: AbortSignal } = {}): Promise<T> {
  const res = await fetch(path, {
    method: init.method ?? "GET",
    headers: {
      ...(init.body !== undefined ? { "content-type": "application/json" } : {}),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
    signal: init.signal,
    credentials: "same-origin",
  });
  if (res.status === 401) onUnauthorized?.();
  if (!res.ok) throw new ApiError(res.status, await res.json().catch(() => null));
  return (await res.json()) as T;
}

/** URLs for <audio>/<img> (which cannot send headers) carry the short-lived session token. */
export const mediaUrl = (path: string, params: Record<string, string> = {}) => {
  const q = new URLSearchParams({ ...params, ...(token ? { s: token } : {}) });
  return `${path}?${q.toString()}`;
};
export const streamUrl = (id: string, quality: Quality) => mediaUrl(`/api/stream/${id}`, { quality });
export const artworkUrl = (id: string) => mediaUrl(`/api/artwork/${id}`);

export function fmtTime(sec: number) {
  if (!Number.isFinite(sec) || sec < 0) return "0:00";
  const s = Math.floor(sec);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  return h ? `${h}:${String(m).padStart(2, "0")}:${String(r).padStart(2, "0")}` : `${m}:${String(r).padStart(2, "0")}`;
}

export function fmtBytes(n: number) {
  if (!n) return "—";
  const u = ["B", "KB", "MB", "GB", "TB"];
  let i = 0;
  let v = n;
  while (v >= 1024 && i < u.length - 1) {
    v /= 1024;
    i++;
  }
  return `${v >= 100 || i === 0 ? Math.round(v) : v.toFixed(1)} ${u[i]}`;
}
