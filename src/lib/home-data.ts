import type { Track } from "@/services/api";

/**
 * Client-side view of `GET /api/home`.
 *
 * The wire format is NOT trusted: every field is normalized on arrival so a
 * missing/garbage stats object (e.g. `{}` or `{ library: undefined }`) can
 * never white-screen the UI with
 * "Cannot read properties of undefined (reading 'totalTracks')".
 */
export type FeaturedAlbum = { album: string; artist: string; tracks: number; coverTrackId: string | null };
export type ContinueItem = { track: Track; positionSec: number };

export type HomeData = {
  total: number;
  recentlyAdded: Track[];
  recentlyPlayed: Track[];
  continueListening: ContinueItem | null;
  quickPlay: Track[];
  featuredAlbums: FeaturedAlbum[];
};

const arr = <T,>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : []);
const num = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) ? v : 0);

function normalizeContinue(r: Record<string, unknown>): ContinueItem | null {
  const c = r.continueListening;
  if (typeof c === "object" && c !== null) {
    const cc = c as Record<string, unknown>;
    if (typeof cc.track === "object" && cc.track !== null) {
      return { track: cc.track as Track, positionSec: num(cc.positionSec) };
    }
    return null;
  }
  // Legacy field names (defensive): { continueTrack, continuePosition }.
  if (typeof r.continueTrack === "object" && r.continueTrack !== null) {
    return { track: r.continueTrack as Track, positionSec: num(r.continuePosition) };
  }
  return null;
}

/**
 * Normalize an `/api/home` response into a fully-populated HomeData.
 * Never throws, regardless of input shape. Pure — unit-tested.
 *
 * `total` is the real contract; the legacy `library.totalTracks` field is
 * accepted as a fallback so either shape reports the same stat.
 */
export function normalizeHomeData(raw: unknown): HomeData {
  const r = (typeof raw === "object" && raw !== null ? raw : {}) as Record<string, unknown>;
  const lib = (typeof r.library === "object" && r.library !== null ? r.library : {}) as Record<string, unknown>;
  return {
    total: num(r.total) || num(lib.totalTracks),
    recentlyAdded: arr<Track>(r.recentlyAdded),
    recentlyPlayed: arr<Track>(r.recentlyPlayed),
    quickPlay: arr<Track>(r.quickPlay),
    featuredAlbums: arr<FeaturedAlbum>(r.featuredAlbums),
    continueListening: normalizeContinue(r),
  };
}

/**
 * Null-safe total-track stat: works with null/undefined/partial data.
 * This is the accessor every render path uses for the library count.
 */
export function totalTracksOf(d: HomeData | null | undefined): number {
  return d ? num(d.total) : 0;
}

/**
 * E4 — Quick play must keep ONE order per session (the server randomises on
 * every fetch). Stored ids pin the order; incoming tracks are re-sorted to
 * match, new arrivals append at the end, vanished ids drop off.
 */
export function stabilizeQuickPlay(storedIds: string[] | null | undefined, incoming: Track[]): Track[] {
  if (!storedIds?.length || incoming.length === 0) return incoming;
  const byId = new Map(incoming.map((t) => [t.id, t]));
  const pinned: Track[] = [];
  for (const id of storedIds) {
    const t = byId.get(id);
    if (t) {
      pinned.push(t);
      byId.delete(id);
    }
  }
  if (pinned.length === 0) return incoming; // none of the session's picks survived
  for (const t of incoming) if (byId.has(t.id)) pinned.push(t); // new arrivals append
  return pinned;
}

const QUICK_KEY = "pmc_quick_v1";

export function readQuickIds(): string[] | null {
  try {
    const raw = sessionStorage.getItem(QUICK_KEY);
    if (!raw) return null;
    const v = JSON.parse(raw);
    return Array.isArray(v) && v.every((x) => typeof x === "string") ? v : null;
  } catch {
    return null;
  }
}

export function writeQuickIds(ids: string[]): void {
  try {
    sessionStorage.setItem(QUICK_KEY, JSON.stringify(ids));
  } catch {
    /* private mode */
  }
}
