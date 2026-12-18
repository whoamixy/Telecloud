import { createHash } from "node:crypto";
import { and, eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import { jobs, tracks, trackVersions } from "@/db/schema";
import { cfg } from "./env";
import { planConversion, QUALITY_INFO, QUALITY_ORDER, type Quality, type SourceInfo } from "@/audio_engine/quality";
import { streamCandidates } from "./stream-candidates";
import { sourceLabel } from "./format";

export type TrackRow = typeof tracks.$inferSelect;
export type VersionRow = typeof trackVersions.$inferSelect;

/** Public shape of a track. Telegram message ids and file ids are intentionally NEVER included. */
export function serializeTrack(t: TrackRow) {
  return {
    id: t.id,
    title: t.title,
    artist: t.artist,
    album: t.album,
    language: t.language,
    trackNo: t.trackNo,
    year: t.year,
    durationSec: t.durationSec,
    hasArtwork: t.hasArtwork,
    favorite: t.favorite,
    status: t.status,
    addedAt: t.addedAt.toISOString(),
    lastPlayedAt: t.lastPlayedAt?.toISOString() ?? null,
    filename: t.originalFilename,
    source: sourceLabel(t),
    sourceLossless: t.sourceLossless,
  };
}
export type TrackDTO = ReturnType<typeof serializeTrack>;

export function sourceInfo(t: TrackRow, ext: string): SourceInfo {
  return {
    codec: (t.sourceCodec as SourceInfo["codec"]) ?? "other",
    container: t.sourceContainer ?? undefined,
    bitrateKbps: t.sourceBitrateKbps ?? undefined,
    sampleRate: t.sourceSampleRate ?? undefined,
    bitDepth: t.sourceBitDepth ?? undefined,
    channels: t.sourceChannels ?? undefined,
    lossless: t.sourceLossless,
    durationSec: t.durationSec,
    sizeBytes: t.sizeBytes,
    ext,
  };
}

export async function qualityMatrix(t: TrackRow) {
  const versions = await db.select().from(trackVersions).where(eq(trackVersions.trackId, t.id));
  const active = await db
    .select()
    .from(jobs)
    .where(and(eq(jobs.trackId, t.id), eq(jobs.kind, "convert"), inArray(jobs.status, ["queued", "processing", "failed"])));
  const original = versions.find((v) => v.quality === "original");
  const ext = original?.ext ?? (t.originalFilename.split(".").pop() || "bin");
  const src = sourceInfo(t, ext);
  const qualities = QUALITY_ORDER.map((q) => {
    const plan = planConversion(src, q);
    const v = versions.find((x) => x.quality === q);
    const job = active.find((j) => j.quality === q);
    let state: "ready" | "original" | "available" | "processing" | "failed" | "missing";
    if (v) state = v.status === "missing" || v.status === "failed" ? "missing" : "ready";
    else if (job?.status === "failed") state = "failed";
    else if (job) state = "processing";
    else if (plan.action === "reuse-original") state = original ? "original" : "missing";
    else state = "available";
    return {
      quality: q,
      label: QUALITY_INFO[q].label,
      headline: QUALITY_INFO[q].headline,
      state,
      authenticity: v?.authenticity ?? plan.authenticity,
      note: v?.note ?? plan.note,
      sizeBytes: v?.sizeBytes ?? (plan.action === "reuse-original" ? t.sizeBytes : plan.estimatedBytes),
      estimated: !v && plan.action !== "reuse-original",
      error: job?.status === "failed" ? job.error : null,
    };
  });
  return {
    qualities,
    original: original
      ? {
          ext: original.ext,
          sizeBytes: original.sizeBytes,
          status: original.status,
          verifiedAt: original.verifiedAt?.toISOString() ?? null,
        }
      : null,
    versions: versions.map((v) => ({
      quality: v.quality,
      ext: v.ext,
      sizeBytes: v.sizeBytes,
      status: v.status,
      authenticity: v.authenticity,
      verifiedAt: v.verifiedAt?.toISOString() ?? null,
    })),
  };
}

/** Pick the version to stream for a requested quality, falling back honestly. */
export async function resolveVersion(t: TrackRow, requested: Quality | null) {
  const versions = await db.select().from(trackVersions).where(eq(trackVersions.trackId, t.id));
  return streamCandidates(versions, requested, cfg().isLocalApi)[0] ?? null;
}

/** Weak ETag over the JSON body — lets an unchanged list cost one tiny 304. */
export function computeEtag(data: unknown): string {
  return `W/"${createHash("sha1").update(JSON.stringify(data)).digest("base64url").slice(0, 24)}"`;
}

/** Return a 304 when the client already holds this exact payload (spec §5.1). */
export function notModified(req: Request, data: unknown): Response | null {
  const etag = computeEtag(data);
  if (req.headers.get("if-none-match") === etag) return new Response(null, { status: 304, headers: { etag } });
  return null;
}

export const json = (data: unknown, init?: ResponseInit) =>
  Response.json(data, { ...init, headers: { "cache-control": "private, no-store", etag: computeEtag(data), ...(init?.headers ?? {}) } });

export function intParam(url: URL, name: string, def: number, max: number) {
  const n = Number(url.searchParams.get(name));
  if (!Number.isFinite(n) || n < 0 || url.searchParams.get(name) === null) return def;
  return Math.min(Math.floor(n), max);
}
