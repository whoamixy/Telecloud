import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import { jobs, tracks } from "@/db/schema";
import { cfg } from "./env";
import { deleteMessage, downloadToFile, editMessageText, sendMessage } from "./telegram";
import { esc, fmtBytes, sourceLabel } from "./format";
import { extractMetadata } from "@/audio_engine/metadata";
import { mimeForExt, planConversion, QUALITY_INFO, type Quality, type SourceInfo } from "@/audio_engine/quality";
import { convertWithPlan } from "@/audio_engine/processor";
import { prepareArtwork, tmpRoot } from "@/audio_engine/artwork";
import { storeArtwork, storeGenerated, storeOriginal } from "@/telegram_storage/uploader";
import {
  audit,
  findByHash,
  findSimilarTrack,
  getTrack,
  getVersions,
  newTrackId,
  refreshTrackStatus,
  upsertVersion,
} from "@/telegram_storage/indexer";
import { scheduleSnapshot } from "@/telegram_storage/recovery";
import { detectLanguage } from "@/lib/language";
import type { CaptionTrack } from "@/telegram_storage/caption";

export type IngestPayload = {
  chatId: number;
  messageId: number;
  statusMsgId?: number;
  kind: "audio" | "document";
  fileId: string;
  fileUniqueId: string;
  fileName: string;
  mime?: string;
  fileSize?: number;
  tgTitle?: string;
  tgPerformer?: string;
  tgDuration?: number;
  quality: Quality;
};
export type ConvertPayload = { chatId?: number; quality: Quality };

const MAX_ATTEMPTS = 3;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

type JobKind = "ingest" | "convert";
type JobRow = typeof jobs.$inferSelect;
const g = globalThis as typeof globalThis & { __laneWorkers?: Record<JobKind, number> };

export async function enqueueIngest(p: IngestPayload) {
  const [row] = await db.insert(jobs).values({ kind: "ingest", quality: p.quality, payload: p as never }).returning();
  kick();
  return row.id;
}

export async function enqueueConvert(trackId: string, quality: Quality, chatId?: number) {
  const [existing] = await db
    .select()
    .from(jobs)
    .where(and(eq(jobs.kind, "convert"), eq(jobs.trackId, trackId), eq(jobs.quality, quality), inArray(jobs.status, ["queued", "processing"])));
  if (existing) return existing.id;
  const [row] = await db
    .insert(jobs)
    .values({ kind: "convert", trackId, quality, payload: { chatId, quality } as never })
    .returning();
  kick();
  return row.id;
}

/** On boot: anything left in "processing" was interrupted by a restart → run it again. */
export async function resumeInterruptedJobs() {
  await db.update(jobs).set({ status: "queued", updatedAt: new Date() }).where(eq(jobs.status, "processing"));
  kick();
}

export async function retryFailedJobs() {
  const rows = await db.update(jobs).set({ status: "queued", attempts: 0, error: null, updatedAt: new Date() }).where(eq(jobs.status, "failed")).returning();
  kick();
  return rows.length;
}

/**
 * Job lanes. Uploads (ingest) run with parallelism and never wait behind a
 * long FFmpeg encode (convert) — this was the main cause of "stuck" batches:
 * previously ONE worker processed everything FIFO, so a 10-minute conversion
 * blocked every queued upload.
 */
const LANES: Record<JobKind, number> = { ingest: 2, convert: 1 };

export function kick() {
  const st = (g.__laneWorkers ??= { ingest: 0, convert: 0 });
  for (const kind of Object.keys(LANES) as JobKind[]) startWorkers(kind, st);
}

function startWorkers(kind: JobKind, st: Record<JobKind, number>) {
  while (st[kind] < LANES[kind]) {
    st[kind]++;
    void runLane(kind)
      .catch((e) => console.error(`[job ${kind}] worker error:`, (e as Error).message))
      .finally(() => {
        st[kind]--;
        // Lost-wakeup guard: an enqueue may have landed while this worker was
        // exiting (after its final claim came back empty). Decrement FIRST,
        // then re-check — any queued job starts a fresh worker.
        void countQueued(kind)
          .then((n) => {
            if (n > 0) kick();
          })
          .catch(() => undefined);
      });
  }
}

async function countQueued(kind: JobKind): Promise<number> {
  const [{ n }] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(jobs)
    .where(and(eq(jobs.status, "queued"), eq(jobs.kind, kind)));
  return n;
}

/** Ingest jobs waiting (queued or processing) — used for the batch limit. */
export async function pendingIngestCount(): Promise<number> {
  const [{ n }] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(jobs)
    .where(and(eq(jobs.kind, "ingest"), inArray(jobs.status, ["queued", "processing"])));
  return n;
}

/** Atomically claim the oldest queued job of a lane (safe with parallel workers). */
async function claimJob(kind: JobKind): Promise<JobRow | null> {
  return db.transaction(async (tx) => {
    const [job] = await tx
      .select()
      .from(jobs)
      .where(and(eq(jobs.status, "queued"), eq(jobs.kind, kind)))
      .orderBy(asc(jobs.id))
      .limit(1)
      .for("update", { skipLocked: true });
    if (!job) return null;
    const [upd] = await tx
      .update(jobs)
      .set({ status: "processing", attempts: job.attempts + 1, updatedAt: new Date() })
      .where(eq(jobs.id, job.id))
      .returning();
    return upd ?? null;
  });
}

async function runLane(kind: JobKind) {
  for (;;) {
    let job: JobRow | null;
    try {
      job = await claimJob(kind);
    } catch (e) {
      console.error(`[job ${kind}] claim failed:`, (e as Error).message);
      await sleep(2000);
      continue;
    }
    if (!job) return; // lane idle — startWorkers' finally-guard covers new arrivals
    try {
      if (job.kind === "ingest") await runIngest(job.id, job.payload as unknown as IngestPayload, job.trackId);
      else await runConvert(job.trackId!, job.payload as unknown as ConvertPayload);
      await db.update(jobs).set({ status: "done", error: null, updatedAt: new Date() }).where(eq(jobs.id, job.id));
    } catch (e) {
      const msg = (e as Error).message ?? String(e);
      console.error(`[job ${job.id}] failed:`, msg);
      const permanent = /FFmpeg is not installed|too big/i.test(msg);
      const attempts = job.attempts; // already incremented by claimJob
      const final = permanent || attempts >= MAX_ATTEMPTS;
      await db
        .update(jobs)
        .set({ status: final ? "failed" : "queued", error: msg.slice(0, 500), updatedAt: new Date() })
        .where(eq(jobs.id, job.id));
      if (final) {
        const chat = (job.payload as { chatId?: number }).chatId;
        if (chat) {
          await sendMessage(
            chat,
            `⚠️ <b>Backup step failed</b>\n${esc(msg.slice(0, 300))}\n\nThe original is never deleted. Use /backup → Retry failed to try again.`,
          ).catch(() => undefined);
        }
        if (job.trackId) await refreshTrackStatus(job.trackId).catch(() => undefined);
      } else {
        await sleep(5000 * attempts);
      }
    }
  }
}

/* --------------------------------- helpers -------------------------------- */

function sha256File(p: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const h = crypto.createHash("sha256");
    fs.createReadStream(p)
      .on("data", (d) => h.update(d))
      .on("error", reject)
      .on("end", () => resolve(h.digest("hex")));
  });
}

function sourceFromTrack(t: typeof tracks.$inferSelect, ext: string): SourceInfo {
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

export function toCaptionTrack(t: typeof tracks.$inferSelect): CaptionTrack {
  return { ...t, sourceLossless: t.sourceLossless };
}

async function progress(p: { chatId?: number; statusMsgId?: number }, text: string) {
  if (!p.chatId || !p.statusMsgId) return;
  await editMessageText(p.chatId, p.statusMsgId, text).catch(() => undefined);
}

/** Spinner frames for live step/progress feedback. */
const FRAMES = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"];

/**
 * Animated heartbeat: re-edits the status message every ~1.4s while a long
 * operation (download) runs, so the bot chat shows live progress instead of
 * a frozen message. Returns a stop function.
 */
function startHeartbeat(p: { chatId?: number; statusMsgId?: number }, text: () => string): () => void {
  if (!p.chatId || !p.statusMsgId) return () => undefined;
  const chatId = p.chatId;
  const statusMsgId = p.statusMsgId;
  let last = 0;
  const timer = setInterval(() => {
    const now = Date.now();
    if (now - last < 1400) return; // stay well under Telegram's edit rate
    last = now;
    void editMessageText(chatId, statusMsgId, text()).catch(() => undefined);
  }, 700);
  return () => clearInterval(timer);
}

export function qualityKeyboard(trackId: string) {
  const q: Quality[] = ["low", "high", "lossless", "hifi"];
  return {
    inline_keyboard: [q.map((k) => ({ text: QUALITY_INFO[k].label, callback_data: `cv:${trackId}:${k}` }))],
  };
}

/* --------------------------------- ingest --------------------------------- */

async function runIngest(jobId: number, p: IngestPayload, existingTrackId: string | null) {
  const work = fs.mkdtempSync(path.join(tmpRoot(), "job-"));
  try {
    const fileName = p.fileName || `${p.fileUniqueId}.bin`;
    const ext = path.extname(fileName).slice(1).toLowerCase() || "bin";
    const local = path.join(work, `source.${ext}`);
    let frame = 0;
    const step = (n: number, label: string) =>
      progress(p, `${FRAMES[frame++ % FRAMES.length]} <b>Backing up…</b>\n${n}/4 ${label}`);

    let dlGot = 0;
    let dlTotal = p.fileSize ?? 0;
    await step(1, "Downloading");
    const stopHeartbeat = startHeartbeat(p, () =>
      `${FRAMES[frame++ % FRAMES.length]} <b>Backing up…</b>\n1/4 Downloading${
        dlTotal ? ` — ${fmtBytes(dlGot)} / ${fmtBytes(dlTotal)}` : dlGot ? ` — ${fmtBytes(dlGot)}` : ""
      }`,
    );

    let downloaded = false;
    let downloadNote = "";
    try {
      await downloadToFile(p.fileId, local, (got, total) => {
        dlGot = got;
        if (total) dlTotal = total;
      });
      downloaded = true;
    } catch (e) {
      downloadNote = (e as Error).message;
    } finally {
      stopHeartbeat();
    }

    let sha: string | null = null;
    if (downloaded) {
      sha = await sha256File(local);
      const dup = await findByHash(sha);
      if (dup && dup.id !== existingTrackId) {
        await progress(p, `♻️ <b>Duplicate detected</b>\nThis exact file is already in your library as <code>${dup.id}</code> — ${esc(dup.title)} by ${esc(dup.artist)}.\nNothing was uploaded again.`);
        // Byte-identical content is already stored → safe to tidy the inbox.
        if (p.chatId && p.messageId) await deleteMessage(p.chatId, p.messageId).catch(() => undefined);
        return;
      }
    }

    await step(2, "Reading metadata");
    const hints = { title: p.tgTitle, artist: p.tgPerformer, durationSec: p.tgDuration };
    const meta = downloaded
      ? await extractMetadata(local, fileName, hints)
      : {
          title: p.tgTitle || path.basename(fileName, path.extname(fileName)),
          artist: p.tgPerformer || "Unknown Artist",
          album: "Unknown Album",
          source: {
            codec: (["mp3", "flac", "aac"].includes(ext) ? ext : ext === "m4a" ? "aac" : ext === "wav" ? "pcm" : "other") as SourceInfo["codec"],
            lossless: ["flac", "wav", "aiff"].includes(ext),
            durationSec: p.tgDuration ?? 0,
            sizeBytes: p.fileSize ?? 0,
            ext,
          } satisfies SourceInfo,
          cover: undefined,
          albumArtist: undefined,
          trackNo: undefined,
          year: undefined,
          genre: undefined,
        };

    let trackId = existingTrackId;
    let track = trackId ? await getTrack(trackId) : null;
    if (!track) {
      // Near-duplicate guard: same normalized title + artist + duration as an
      // existing track (re-encode / re-upload of the same recording).
      const sim = await findSimilarTrack({ title: meta.title, artist: meta.artist, durationSec: meta.source.durationSec });
      if (sim) {
        await progress(
          p,
          `♻️ <b>Already in your library</b>\nDuplicate detected — same title, artist and duration already stored as <code>${sim.id}</code> — ${esc(sim.title)} by ${esc(sim.artist)}.\nNothing was uploaded again.`,
        );
        return;
      }
      trackId = newTrackId();
      const s = meta.source;
      const [row] = await db
        .insert(tracks)
        .values({
          id: trackId,
          title: meta.title,
          artist: meta.artist,
          album: meta.album,
          albumArtist: meta.albumArtist,
          trackNo: meta.trackNo,
          year: meta.year,
          genre: meta.genre,
          language: detectLanguage(meta.title, meta.artist, meta.album, fileName),
          durationSec: s.durationSec,
          originalFilename: fileName,
          sha256: sha,
          sizeBytes: s.sizeBytes || p.fileSize || 0,
          sourceCodec: s.codec,
          sourceContainer: s.container,
          sourceBitrateKbps: s.bitrateKbps,
          sourceSampleRate: s.sampleRate,
          sourceBitDepth: s.bitDepth,
          sourceChannels: s.channels,
          sourceLossless: s.lossless,
          status: "processing",
        })
        .returning();
      track = row;
      await db.update(jobs).set({ trackId }).where(eq(jobs.id, jobId));
    }

    // ---- Original → Telegram storage channel (independent message) ----
    const versions = await getVersions(track.id);
    if (!versions.some((v) => v.quality === "original")) {
      await step(3, "Saving original to private storage");
      const stored = await storeOriginal(
        toCaptionTrack(track),
        {
          quality: "original",
          ext,
          codec: track.sourceCodec,
          bitrateKbps: track.sourceBitrateKbps,
          sampleRate: track.sourceSampleRate,
          bitDepth: track.sourceBitDepth,
          channels: track.sourceChannels,
          authenticity: "original",
          sizeBytes: track.sizeBytes,
        },
        { kind: p.kind, fileId: p.fileId },
        downloaded ? local : null,
        p.mime || mimeForExt(ext),
      );
      await upsertVersion({
        trackId: track.id,
        quality: "original",
        codec: track.sourceCodec,
        ext,
        mime: p.mime || mimeForExt(ext),
        bitrateKbps: track.sourceBitrateKbps,
        sampleRate: track.sourceSampleRate,
        bitDepth: track.sourceBitDepth,
        channels: track.sourceChannels,
        sizeBytes: stored.size || track.sizeBytes,
        telegramMessageId: stored.messageId,
        telegramFileId: stored.fileId,
        telegramFileUniqueId: stored.fileUniqueId,
        authenticity: "original",
        note: downloaded ? "Original, byte-identical" : "Original (could not be read locally; stored by Telegram reference)",
        status: stored.verified ? "verified" : "stored",
        verifiedAt: stored.verified ? new Date() : null,
      });
    }

    // ---- Artwork ----
    if (!track.hasArtwork && "cover" in meta && meta.cover) {
      try {
        const jpg = await prepareArtwork(meta.cover, work);
        if (jpg) {
          const a = await storeArtwork(track.id, jpg);
          await db.update(tracks).set({ hasArtwork: true, artworkFileId: a.fileId, artworkMessageId: a.messageId }).where(eq(tracks.id, track.id));
        }
      } catch (e) {
        console.error("[artwork]", (e as Error).message);
      }
    }

    await step(4, "Indexing & finalizing");
    await db.update(tracks).set({ status: "ready" }).where(eq(tracks.id, track.id));
    scheduleSnapshot();
    await audit("owner", "track.backup", track.id, { sha256: sha, file: fileName, language: track.language });

    // ---- Quality version (separate job, retryable) ----
    const plan = planConversion(sourceFromTrack(track, ext), p.quality);
    let qualityLine: string;
    if (plan.action === "reuse-original") {
      qualityLine = `${QUALITY_INFO[p.quality].label}: original used — ${plan.note}`;
    } else if (!cfg().autoConvert) {
      qualityLine = `${QUALITY_INFO[p.quality].label}: skipped (AUTO_CONVERT=false) — prepare it on demand below.`;
    } else if (!downloaded) {
      qualityLine = `${QUALITY_INFO[p.quality].label}: not generated — the file is too large to download via the cloud Bot API (${esc(downloadNote)}). Use a Local Bot API Server.`;
    } else {
      await enqueueConvert(track.id, p.quality, p.chatId);
      qualityLine = `${QUALITY_INFO[p.quality].label}: queued — ${esc(QUALITY_INFO[p.quality].headline)}`;
    }

    if (p.chatId && p.statusMsgId) {
      await editMessageText(p.chatId, p.statusMsgId,
        `✅ <b>Backed up to private storage</b>\n\n<b>${esc(track.title)}</b>\n${esc(track.artist)} · ${esc(track.album)}\n\nTrack ID: <code>${track.id}</code>\nSource: ${esc(sourceLabel(track))}\nOriginal: ${fmtBytes(track.sizeBytes)} — stored unchanged\n${qualityLine}\n\nPrepare another quality:`,
        { reply_markup: qualityKeyboard(track.id) },
      ).catch(() => undefined);
    }
    // Inbox hygiene: the upload is stored AND indexed — remove the original
    // incoming message from the owner chat so it never piles up. The report
    // message above stays. Never deletes anything from the storage channel.
    if (p.chatId && p.messageId) await deleteMessage(p.chatId, p.messageId).catch(() => undefined);
  } finally {
    fs.rmSync(work, { recursive: true, force: true }); // temp files never outlive the job
  }
}

/* --------------------------------- convert -------------------------------- */

async function runConvert(trackId: string, p: ConvertPayload) {
  const track = await getTrack(trackId);
  if (!track) throw new Error("Track no longer exists");
  const versions = await getVersions(trackId);
  const original = versions.find((v) => v.quality === "original");
  if (!original) throw new Error("No original stored for this track");
  const existing = versions.find((v) => v.quality === p.quality);
  if (existing && existing.status !== "missing" && existing.status !== "failed") return;

  const plan = planConversion(sourceFromTrack(track, original.ext), p.quality);
  if (plan.action === "reuse-original") return;

  const work = fs.mkdtempSync(path.join(tmpRoot(), "conv-"));
  try {
    const input = path.join(work, `original.${original.ext}`);
    await downloadToFile(original.telegramFileId, input);
    const out = path.join(work, `${p.quality}.${plan.ext}`);
    await convertWithPlan(input, out, plan);
    const size = fs.statSync(out).size;
    const base = path.basename(track.originalFilename, path.extname(track.originalFilename));
    const stored = await storeGenerated(
      toCaptionTrack(track),
      {
        quality: p.quality,
        ext: plan.ext,
        codec: plan.codec,
        bitrateKbps: plan.bitrateKbps,
        sampleRate: plan.sampleRate,
        bitDepth: plan.bitDepth,
        channels: plan.channels,
        authenticity: plan.authenticity,
        sizeBytes: size,
      },
      out,
      `${base} [${QUALITY_INFO[p.quality].label}].${plan.ext}`,
      plan.mime,
    );
    await upsertVersion({
      trackId,
      quality: p.quality,
      codec: plan.codec,
      ext: plan.ext,
      mime: plan.mime,
      bitrateKbps: plan.bitrateKbps,
      sampleRate: plan.sampleRate,
      bitDepth: plan.bitDepth,
      channels: plan.channels,
      sizeBytes: size,
      telegramMessageId: stored.messageId,
      telegramFileId: stored.fileId,
      telegramFileUniqueId: stored.fileUniqueId,
      authenticity: plan.authenticity,
      note: plan.note,
      status: stored.verified ? "verified" : "stored",
      verifiedAt: stored.verified ? new Date() : null,
    });
    await refreshTrackStatus(trackId);
    scheduleSnapshot();
    await audit("owner", "track.convert", trackId, { quality: p.quality, size });
    if (p.chatId) {
      await sendMessage(
        p.chatId,
        `✅ <b>${QUALITY_INFO[p.quality].label}</b> version stored for <code>${trackId}</code>\n${esc(track.title)}\n${fmtBytes(size)} · ${esc(plan.note)}`,
      ).catch(() => undefined);
    }
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
}

export function storageReady() {
  const c = cfg();
  return Boolean(c.botToken && c.storageChatId);
}
