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

/* ---------------- network policy (spec §5.10) ----------------
 * - GETs share an 8-second overall budget (the UI's skeleton→error limit),
 *   split across up to 2 attempts with jittered backoff — idempotent only.
 * - Mutations get one attempt and a longer timeout; never auto-retried.
 * - Failures notify the offline/reachability banner via setNetworkErrorHandler.
 */
export const GET_BUDGET_MS = 8000;
export const MUTATION_TIMEOUT_MS = 15_000;

let onNetworkError: ((down: boolean) => void) | null = null;
/** `down=true` on a transport failure, `down=false` once any request succeeds. */
export function setNetworkErrorHandler(fn: ((down: boolean) => void) | null) {
  onNetworkError = fn;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

type ApiInit = { method?: string; body?: unknown; signal?: AbortSignal; timeoutMs?: number; ifNoneMatch?: string };

async function timedFetch(path: string, init: ApiInit, budgetMs: number): Promise<Response> {
  const ctrl = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    ctrl.abort();
  }, budgetMs);
  const onOuterAbort = () => ctrl.abort();
  init.signal?.addEventListener("abort", onOuterAbort);
  try {
    return await fetch(path, {
      method: init.method ?? "GET",
      headers: {
        ...(init.body !== undefined ? { "content-type": "application/json" } : {}),
        ...(token ? { authorization: `Bearer ${token}` } : {}),
        ...(init.ifNoneMatch ? { "if-none-match": init.ifNoneMatch } : {}),
      },
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
      signal: ctrl.signal,
      credentials: "same-origin",
    });
  } catch (e) {
    if (timedOut) throw new ApiError(0, { error: "The request timed out." });
    if (init.signal?.aborted) throw e; // caller cancelled — not a network fault
    onNetworkError?.(true);
    throw new ApiError(0, { error: "Network error — check your connection." });
  } finally {
    clearTimeout(timer);
    init.signal?.removeEventListener("abort", onOuterAbort);
  }
}

async function request(path: string, init: ApiInit): Promise<Response> {
  const isGet = (init.method ?? "GET") === "GET";
  const budget = init.timeoutMs ?? (isGet ? GET_BUDGET_MS : MUTATION_TIMEOUT_MS);
  const attempts = isGet && !init.signal ? 2 : 1;
  const t0 = Date.now();
  let lastErr: unknown;
  for (let attempt = 0; attempt < attempts; attempt++) {
    const remaining = budget - (Date.now() - t0);
    if (remaining < 400) break;
    // First GET attempt gets ~55% of the budget so a retry still fits inside 8 s.
    const slice = isGet && attempts > 1 && attempt === 0 ? Math.max(900, Math.floor(budget * 0.55)) : remaining;
    try {
      const res = await timedFetch(path, init, Math.min(slice, remaining));
      onNetworkError?.(false); // transport works — clear any offline banner
      if (res.status === 304) return res; // conditional-hit: caller keeps its cache
      if (res.status === 401) onUnauthorized?.();
      if (!res.ok) {
        const err = new ApiError(res.status, await res.json().catch(() => null));
        if (res.status >= 500 && isGet && attempt < attempts - 1) {
          lastErr = err;
          await sleep(200 + Math.random() * 300);
          continue;
        }
        throw err;
      }
      return res;
    } catch (e) {
      if (e instanceof ApiError && e.status > 0 && e.status < 500) throw e; // 4xx / timeout text — no retry
      if (e instanceof DOMException && e.name === "AbortError") throw e;
      lastErr = e;
      if (isGet && attempt < attempts - 1) {
        await sleep(200 + Math.random() * 300);
        continue;
      }
      throw e;
    }
  }
  throw lastErr instanceof Error ? lastErr : new ApiError(0, { error: "Request failed." });
}

export async function api<T>(path: string, init: ApiInit = {}): Promise<T> {
  const res = await request(path, init);
  return (await res.json()) as T;
}

export type CachedResult<T> = { status: 304 } | { status: 200; etag: string | null; data: T };

/**
 * GET with conditional revalidation: sends If-None-Match when the caller has a
 * cached ETag. A 304 means the cache is already fresh — no payload moved.
 */
export async function apiCached<T>(path: string, opts: { ifNoneMatch?: string | null; signal?: AbortSignal } = {}): Promise<CachedResult<T>> {
  const res = await request(path, { ifNoneMatch: opts.ifNoneMatch ?? undefined, signal: opts.signal });
  if (res.status === 304) return { status: 304 };
  return { status: 200, etag: res.headers.get("etag"), data: (await res.json()) as T };
}

/** URLs for <audio>/<img> (which cannot send headers) carry the short-lived session token. */
export const mediaUrl = (path: string, params: Record<string, string> = {}) => {
  const q = new URLSearchParams({ ...params, ...(token ? { s: token } : {}) });
  return `${path}?${q.toString()}`;
};
export const streamUrl = (id: string, quality: Quality) => mediaUrl(`/api/stream/${id}`, { quality });
export const artworkUrl = (id: string, w?: 96 | 256 | 512) => mediaUrl(`/api/artwork/${id}`, w ? { w: String(w) } : {});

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
