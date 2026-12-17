import { and, asc, eq, inArray, isNull, lt, or, sql } from "drizzle-orm";
import { db } from "@/db";
import { jobs, playlistTracks, playlists, trackVersions, tracks } from "@/db/schema";
import { cfg } from "@/lib/env";
import {
  downloadToFile,
  editJsonDocument,
  checkFileReachable,
  forwardMessage,
  deleteMessage,
  getChat,
  pinMessage,
  sendJsonDocument,
  TelegramError,
} from "@/lib/telegram";
import { tmpRoot } from "@/audio_engine/artwork";
import { audit, getSetting, indexStorageMessage, refreshTrackStatus, setSetting } from "./indexer";
import fs from "node:fs";
import path from "node:path";

/*
 * TELEGRAM LIMITATION: the Bot API cannot list a channel's history.
 * Reliable alternative used here:
 *   1. A catalog snapshot (JSON document) is kept PINNED in the storage channel (edited in place, never deleted).
 *   2. Every stored message carries a machine-readable caption.
 *   3. Reindex = restore snapshot, then probe message ids after the last known one (forward → parse caption → remove the temporary forward).
 */

type Snapshot = {
  schema: 1;
  createdAt: string;
  tracks: Record<string, unknown>[];
  versions: Record<string, unknown>[];
  playlists: Record<string, unknown>[];
  playlistTracks: Record<string, unknown>[];
};

const g = globalThis as typeof globalThis & { __pmcSnapTimer?: NodeJS.Timeout; __pmcReindexing?: boolean };

export function scheduleSnapshot(delayMs = 90_000) {
  if (g.__pmcSnapTimer) clearTimeout(g.__pmcSnapTimer);
  g.__pmcSnapTimer = setTimeout(() => {
    saveSnapshot().catch((e) => console.error("[snapshot]", e));
  }, delayMs);
}

export async function buildSnapshot(): Promise<Snapshot> {
  const [t, v, p, pt] = await Promise.all([
    db.select().from(tracks),
    db.select().from(trackVersions),
    db.select().from(playlists),
    db.select().from(playlistTracks),
  ]);
  return {
    schema: 1,
    createdAt: new Date().toISOString(),
    tracks: t as never,
    versions: v as never,
    playlists: p as never,
    playlistTracks: pt as never,
  };
}

export async function saveSnapshot(): Promise<{ messageId: number; tracks: number; pinned: boolean }> {
  const storage = cfg().storageChatId;
  const snap = await buildSnapshot();
  const json = JSON.stringify(snap);
  const caption = `CATALOG SNAPSHOT\nTRACKS: ${snap.tracks.length}\nUPDATED: ${snap.createdAt}\nThis pinned message lets the library index be rebuilt. Do not delete.`;
  let messageId = await getSetting<number | null>("snapshot_message_id", null);
  let pinned = false;
  if (messageId) {
    try {
      await editJsonDocument(storage, messageId, "catalog-snapshot.json", json, caption);
    } catch (e) {
      if (!(e instanceof TelegramError && /not modified/i.test(e.message))) messageId = null;
    }
  }
  if (!messageId) {
    const msg = await sendJsonDocument(storage, "catalog-snapshot.json", json, caption);
    messageId = msg.message_id;
    await setSetting("snapshot_message_id", messageId);
    try {
      await pinMessage(storage, messageId);
      pinned = true;
    } catch {
      pinned = false;
    }
  } else {
    pinned = true;
  }
  await setSetting("snapshot_at", new Date().toISOString());
  return { messageId, tracks: snap.tracks.length, pinned };
}

const d = (x: unknown) => (x ? new Date(x as string) : null);

export async function importSnapshot(snap: Snapshot): Promise<{ tracks: number; versions: number }> {
  let tc = 0;
  let vc = 0;
  for (const t of snap.tracks as Record<string, never>[]) {
    const row = {
      ...(t as object),
      addedAt: d(t.addedAt) ?? new Date(),
      lastPlayedAt: d(t.lastPlayedAt),
    } as typeof tracks.$inferInsert;
    await db.insert(tracks).values(row).onConflictDoNothing();
    tc++;
  }
  for (const v of snap.versions as Record<string, never>[]) {
    const { id: _ignored, ...rest } = v as Record<string, unknown>;
    void _ignored;
    const row = { ...rest, createdAt: d(rest.createdAt) ?? new Date(), verifiedAt: d(rest.verifiedAt) } as typeof trackVersions.$inferInsert;
    await db.insert(trackVersions).values(row).onConflictDoNothing();
    vc++;
  }
  for (const p of snap.playlists as Record<string, unknown>[]) {
    await db
      .insert(playlists)
      .values({ id: p.id as number, name: p.name as string, createdAt: d(p.createdAt) ?? new Date() })
      .onConflictDoNothing();
  }
  if (snap.playlists.length) {
    await db.execute(sql`select setval(pg_get_serial_sequence('playlists','id'), greatest((select max(id) from playlists), 1))`);
  }
  for (const pt of snap.playlistTracks as Record<string, unknown>[]) {
    await db
      .insert(playlistTracks)
      .values({
        playlistId: pt.playlistId as number,
        trackId: pt.trackId as string,
        position: pt.position as number,
        addedAt: d(pt.addedAt) ?? new Date(),
      })
      .onConflictDoNothing();
  }
  return { tracks: tc, versions: vc };
}

export type ReindexReport = {
  snapshot: "restored" | "none" | "failed";
  snapshotTracks: number;
  scanned: number;
  indexed: number;
  stoppedAt: number;
  notes: string[];
  totalTracks: number;
  totalVersions: number;
};

/** Rebuild the library index from Telegram storage. Safe to run repeatedly. */
export async function reindexFromTelegram(opts: { scanLimit?: number; actor?: string } = {}): Promise<ReindexReport> {
  if (g.__pmcReindexing) throw new Error("A re-index is already running");
  g.__pmcReindexing = true;
  const c = cfg();
  const report: ReindexReport = {
    snapshot: "none",
    snapshotTracks: 0,
    scanned: 0,
    indexed: 0,
    stoppedAt: 0,
    notes: [],
    totalTracks: 0,
    totalVersions: 0,
  };
  try {
    // 1) Pinned catalog snapshot
    try {
      const chat = await getChat(c.storageChatId);
      const doc = chat.pinned_message?.document;
      if (doc && doc.file_name === "catalog-snapshot.json") {
        const f = path.join(tmpRoot(), `snapshot-${Date.now()}.json`);
        try {
          await downloadToFile(doc.file_id, f);
          const snap = JSON.parse(fs.readFileSync(f, "utf8")) as Snapshot;
          const r = await importSnapshot(snap);
          report.snapshot = "restored";
          report.snapshotTracks = r.tracks;
          await setSetting("snapshot_message_id", chat.pinned_message!.message_id);
        } finally {
          fs.rmSync(f, { force: true });
        }
      } else {
        report.notes.push("No pinned catalog snapshot found in the storage channel.");
      }
    } catch (e) {
      report.snapshot = "failed";
      report.notes.push(`Snapshot restore failed: ${(e as Error).message}`);
    }

    // 2) Probe message ids newer than anything we know of, by forwarding to the owner's chat and parsing captions.
    const known = await db
      .select({ m: sql<number>`coalesce(max(${trackVersions.telegramMessageId}),0)` })
      .from(trackVersions);
    const snapId = await getSetting<number | null>("snapshot_message_id", null);
    let cursor = await getSetting<number>("scan_cursor", 0);
    cursor = Math.max(cursor, Number(known[0]?.m ?? 0), snapId ?? 0) ;
    // If the index is empty and no snapshot existed, scan from the beginning.
    const [{ n }] = await db.select({ n: sql<number>`count(*)::int` }).from(trackVersions);
    if (n === 0) cursor = 0;
    const limit = opts.scanLimit ?? 300;
    let misses = 0;
    let id = cursor;
    for (let i = 0; i < limit && misses < 40; i++) {
      id += 1;
      report.scanned++;
      try {
        const fwd = await forwardMessage(c.ownerId, c.storageChatId, id);
        misses = 0;
        const r = await indexStorageMessage({ ...fwd, message_id: id });
        if (r !== "ignored") report.indexed++;
        await deleteMessage(c.ownerId, fwd.message_id).catch(() => undefined);
        await setSetting("scan_cursor", id);
      } catch (e) {
        if (e instanceof TelegramError && e.code === 400) misses++;
        else if (e instanceof TelegramError && e.code === 429) await new Promise((r) => setTimeout(r, 3000));
        else throw e;
      }
      await new Promise((r) => setTimeout(r, 40));
    }
    report.stoppedAt = id;
    if (misses >= 40) report.notes.push("Reached the end of the storage channel.");
    else report.notes.push("Scan limit reached — run recovery again to continue.");

    // Recompute track states
    const ids = await db.select({ id: tracks.id }).from(tracks);
    for (const t of ids) await refreshTrackStatus(t.id);

    const [{ tc }] = await db.select({ tc: sql<number>`count(*)::int` }).from(tracks);
    const [{ vc }] = await db.select({ vc: sql<number>`count(*)::int` }).from(trackVersions);
    report.totalTracks = tc;
    report.totalVersions = vc;
    await setSetting("last_reindex", { at: new Date().toISOString(), ...report });
    await audit(opts.actor ?? "owner", "recovery.reindex", null, { ...report });
    return report;
  } finally {
    g.__pmcReindexing = false;
  }
}

/**
 * Verify stored versions are still reachable on Telegram. Oldest-verified first.
 * Only a DEFINITE "file not found" marks a copy missing — rate limits (429),
 * 5xx and network failures are counted as `transient` and leave the status
 * untouched, so a Telegram blip can no longer hide healthy files from playback.
 */
export async function verifyBackups(limit = 25): Promise<{ checked: number; ok: number; missing: number; transient: number }> {
  const rows = await db
    .select()
    .from(trackVersions)
    .where(or(isNull(trackVersions.verifiedAt), lt(trackVersions.verifiedAt, new Date(Date.now() - 6 * 3600_000))))
    .orderBy(asc(trackVersions.verifiedAt))
    .limit(limit);
  let ok = 0;
  let missing = 0;
  let transient = 0;
  const touched = new Set<string>();
  for (const v of rows) {
    try {
      const state = await checkFileReachable(v.telegramFileId);
      if (state === "ok") {
        ok++;
        await db.update(trackVersions).set({ status: "verified", verifiedAt: new Date() }).where(eq(trackVersions.id, v.id));
      } else if (state === "missing") {
        missing++;
        await db.update(trackVersions).set({ status: "missing", verifiedAt: new Date() }).where(eq(trackVersions.id, v.id));
        console.warn(`[verify] ${v.trackId}/${v.quality} msg #${v.telegramMessageId}: file is gone on Telegram — marked missing`);
      } else {
        transient++;
        console.warn(
          `[verify] ${v.trackId}/${v.quality} msg #${v.telegramMessageId}: transient Telegram/network error — status left as "${v.status}"`,
        );
      }
      touched.add(v.trackId);
    } catch (e) {
      transient++;
      console.warn(`[verify] ${v.trackId}/${v.quality}: unexpected error, status unchanged — ${(e as Error).message}`);
    }
    await new Promise((r) => setTimeout(r, 60));
  }
  for (const id of touched) await refreshTrackStatus(id);
  await setSetting("last_verification", { at: new Date().toISOString(), checked: rows.length, ok, missing, transient });
  return { checked: rows.length, ok, missing, transient };
}

export async function backupSummary() {
  const [t] = await db.select({ n: sql<number>`count(*)::int` }).from(tracks);
  const byStatus = await db
    .select({ status: trackVersions.status, n: sql<number>`count(*)::int`, bytes: sql<number>`coalesce(sum(${trackVersions.sizeBytes}),0)::float8` })
    .from(trackVersions)
    .groupBy(trackVersions.status);
  const byQuality = await db
    .select({ quality: trackVersions.quality, n: sql<number>`count(*)::int`, bytes: sql<number>`coalesce(sum(${trackVersions.sizeBytes}),0)::float8` })
    .from(trackVersions)
    .groupBy(trackVersions.quality);
  const jobRows = await db
    .select({ status: jobs.status, n: sql<number>`count(*)::int` })
    .from(jobs)
    .where(inArray(jobs.status, ["queued", "processing", "failed"]))
    .groupBy(jobs.status);
  const [unprotected] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(tracks)
    .where(
      and(
        sql`not exists (select 1 from ${trackVersions} v where v.track_id = ${tracks.id} and v.quality = 'original')`,
      ),
    );
  return {
    tracks: t.n,
    versionsByStatus: byStatus,
    versionsByQuality: byQuality,
    jobs: jobRows,
    tracksWithoutOriginal: unprotected.n,
    lastVerification: await getSetting<unknown>("last_verification", null),
    lastReindex: await getSetting<unknown>("last_reindex", null),
    snapshotAt: await getSetting<string | null>("snapshot_at", null),
    snapshotMessageId: await getSetting<number | null>("snapshot_message_id", null),
  };
}
