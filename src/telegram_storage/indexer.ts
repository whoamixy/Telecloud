import crypto from "node:crypto";
import { and, eq, isNull, sql } from "drizzle-orm";
import { db } from "@/db";
import { auditLogs, botState, playlistTracks, plays, settings, trackVersions, tracks } from "@/db/schema";
import { mimeForExt } from "@/audio_engine/quality";
import { captionToRecords, parseCaption } from "./caption";
import { isSameSong, type SongMeta } from "@/lib/dedup";
import { detectLanguage } from "@/lib/language";
import type { TgMessage } from "@/lib/telegram";

export type TrackRow = typeof tracks.$inferSelect;
export type VersionRow = typeof trackVersions.$inferSelect;

const ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
export function newTrackId() {
  const bytes = crypto.randomBytes(8);
  let s = "";
  for (const b of bytes) s += ALPHABET[b % ALPHABET.length];
  return `MC-${s}`;
}

export const isTrackId = (s: string) => /^MC-[A-HJKMNP-Z2-9]{8}$/.test(s.trim());

export async function audit(actor: string, action: string, targetId?: string | null, details: Record<string, unknown> = {}) {
  await db.insert(auditLogs).values({ actor, action, targetId: targetId ?? null, details });
}

/* ------------------------------ settings KV -------------------------------- */

export type Prefs = {
  quality: "low" | "high" | "lossless" | "hifi";
  autoplayNext: boolean;
  resume: boolean;
  theme: "obsidian" | "graphite" | "light" | "auto";
};
export const DEFAULT_PREFS: Prefs = { quality: "high", autoplayNext: true, resume: true, theme: "auto" };

export async function getSetting<T>(key: string, fallback: T): Promise<T> {
  const [row] = await db.select().from(settings).where(eq(settings.key, key));
  return row ? (row.value as T) : fallback;
}
export async function setSetting(key: string, value: unknown) {
  await db
    .insert(settings)
    .values({ key, value })
    .onConflictDoUpdate({ target: settings.key, set: { value, updatedAt: new Date() } });
}
export async function getPrefs(): Promise<Prefs> {
  return { ...DEFAULT_PREFS, ...(await getSetting<Partial<Prefs>>("prefs", {})) };
}

/* ------------------------------- bot state --------------------------------- */

export async function setBotState(chatId: string, state: string, data: Record<string, unknown> = {}, ttlMin = 5) {
  const expiresAt = new Date(Date.now() + ttlMin * 60000);
  await db
    .insert(botState)
    .values({ chatId, state, data, expiresAt })
    .onConflictDoUpdate({ target: botState.chatId, set: { state, data, expiresAt } });
}
export async function getBotState(chatId: string) {
  const [row] = await db.select().from(botState).where(eq(botState.chatId, chatId));
  if (!row) return null;
  if (row.expiresAt.getTime() < Date.now()) {
    await clearBotState(chatId);
    return null;
  }
  return row;
}
export async function clearBotState(chatId: string) {
  await db.delete(botState).where(eq(botState.chatId, chatId));
}

/* ------------------------------- upserts ----------------------------------- */

export async function upsertVersion(v: typeof trackVersions.$inferInsert) {
  await db
    .insert(trackVersions)
    .values(v)
    .onConflictDoUpdate({
      target: [trackVersions.trackId, trackVersions.quality],
      set: {
        codec: v.codec,
        ext: v.ext,
        mime: v.mime,
        bitrateKbps: v.bitrateKbps,
        sampleRate: v.sampleRate,
        bitDepth: v.bitDepth,
        channels: v.channels,
        sizeBytes: v.sizeBytes,
        telegramMessageId: v.telegramMessageId,
        telegramFileId: v.telegramFileId,
        telegramFileUniqueId: v.telegramFileUniqueId,
        authenticity: v.authenticity,
        note: v.note,
        status: v.status,
        verifiedAt: v.verifiedAt,
      },
    });
}

export async function findByHash(sha: string) {
  const [t] = await db.select().from(tracks).where(eq(tracks.sha256, sha));
  return t ?? null;
}

/**
 * Near-duplicate lookup: same normalized title + artist + duration as an
 * existing (non-trashed) track. Compared in JS because normalization is
 * script-aware; personal-library scale, only run when creating a new track.
 */
export async function findSimilarTrack(m: SongMeta) {
  const rows = await db
    .select({ id: tracks.id, title: tracks.title, artist: tracks.artist, durationSec: tracks.durationSec })
    .from(tracks)
    .where(isNull(tracks.deletedAt));
  return rows.find((r) => isSameSong(m, r)) ?? null;
}

/** Detect + store the language section for rows that predate language tagging. */
export async function backfillLanguages(batch = 500): Promise<number> {
  let total = 0;
  for (let round = 0; round < 20; round++) {
    const rows = await db
      .select({
        id: tracks.id,
        title: tracks.title,
        artist: tracks.artist,
        album: tracks.album,
        originalFilename: tracks.originalFilename,
      })
      .from(tracks)
      .where(isNull(tracks.language))
      .limit(batch);
    if (!rows.length) break;
    for (const r of rows) {
      const lang = detectLanguage(r.title, r.artist, r.album, r.originalFilename);
      await db.update(tracks).set({ language: lang }).where(eq(tracks.id, r.id));
    }
    total += rows.length;
    if (rows.length < batch) break;
  }
  return total;
}

export async function getTrack(id: string) {
  const [t] = await db.select().from(tracks).where(eq(tracks.id, id));
  return t ?? null;
}

export async function getVersions(trackId: string) {
  return db.select().from(trackVersions).where(eq(trackVersions.trackId, trackId));
}

/** Index a storage-channel message (live channel_post or recovery scan) from its caption. */
export async function indexStorageMessage(msg: TgMessage): Promise<"track" | "artwork" | "ignored"> {
  const cap = parseCaption(msg.caption);
  if (!cap) return "ignored";
  const trackId = cap["TRACK ID"];
  if (!isTrackId(trackId)) return "ignored";

  if (msg.caption?.startsWith("ARTWORK") && msg.photo?.length) {
    const best = msg.photo[msg.photo.length - 1];
    await db
      .update(tracks)
      .set({ hasArtwork: true, artworkFileId: best.file_id, artworkMessageId: msg.message_id })
      .where(eq(tracks.id, trackId));
    return "artwork";
  }

  const file = msg.document ?? msg.audio;
  if (!file) return "ignored";
  const { track, version } = captionToRecords(cap);
  const [existing] = await db.select().from(tracks).where(eq(tracks.id, track.id));
  if (!existing) {
    await db
      .insert(tracks)
      .values({ ...track, status: "ready", sizeBytes: version.quality === "original" ? version.sizeBytes : 0 })
      .onConflictDoNothing();
  }
  await upsertVersion({
    trackId: track.id,
    quality: version.quality,
    codec: version.codec,
    ext: version.ext,
    mime: mimeForExt(version.ext),
    bitrateKbps: version.bitrateKbps,
    sampleRate: version.sampleRate,
    bitDepth: version.bitDepth,
    channels: version.channels,
    sizeBytes: file.file_size ?? version.sizeBytes,
    telegramMessageId: msg.message_id,
    telegramFileId: file.file_id,
    telegramFileUniqueId: file.file_unique_id,
    authenticity: version.authenticity,
    note: "Recovered from storage-channel caption",
    status: "stored",
  });
  return "track";
}

/** Remove ONLY index rows for one track (used by the owner-confirmed deletion flow). */
export async function removeTrackRows(trackId: string) {
  await db.delete(plays).where(eq(plays.trackId, trackId));
  await db.delete(playlistTracks).where(eq(playlistTracks.trackId, trackId));
  await db.delete(trackVersions).where(eq(trackVersions.trackId, trackId));
  await db.delete(tracks).where(eq(tracks.id, trackId));
}

export async function refreshTrackStatus(trackId: string) {
  const vs = await getVersions(trackId);
  const hasOriginal = vs.some((v) => v.quality === "original");
  const anyMissing = vs.some((v) => v.status === "missing" || v.status === "failed");
  const status = !hasOriginal ? "missing" : anyMissing ? "partial" : "ready";
  await db.update(tracks).set({ status }).where(and(eq(tracks.id, trackId), sql`${tracks.status} <> 'processing'`));
  return status;
}
