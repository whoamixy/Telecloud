import path from "node:path";
import { cfg } from "@/lib/env";
import { deleteMessage, sendMessage, type TgMessage } from "@/lib/telegram";
import { enqueueIngest, pendingIngestCount } from "@/lib/jobs";
import { canAcceptBatch } from "@/lib/ingest-rules";
import { findSimilarTrack, getPrefs } from "@/telegram_storage/indexer";
import { db } from "@/db";
import { trackVersions, tracks } from "@/db/schema";
import { and, eq } from "drizzle-orm";
import { esc } from "@/lib/format";

const AUDIO_EXT = new Set(["mp3", "flac", "wav", "m4a", "aac", "ogg", "oga", "opus", "aif", "aiff", "wma", "alac", "mp4"]);
const CLOUD_DOWNLOAD_LIMIT = 20 * 1024 * 1024; // Bot API getFile limit

export function extractIncomingAudio(msg: TgMessage) {
  if (msg.audio) {
    const a = msg.audio;
    return {
      kind: "audio" as const,
      fileId: a.file_id,
      fileUniqueId: a.file_unique_id,
      fileName: a.file_name || `${a.performer ? a.performer + " - " : ""}${a.title || a.file_unique_id}.${(a.mime_type || "audio/mpeg").includes("mp4") ? "m4a" : (a.mime_type || "").includes("flac") ? "flac" : "mp3"}`,
      mime: a.mime_type,
      fileSize: a.file_size,
      title: a.title,
      performer: a.performer,
      duration: a.duration,
    };
  }
  const d = msg.document;
  if (d) {
    const ext = path.extname(d.file_name || "").slice(1).toLowerCase();
    if ((d.mime_type || "").startsWith("audio/") || AUDIO_EXT.has(ext)) {
      return {
        kind: "document" as const,
        fileId: d.file_id,
        fileUniqueId: d.file_unique_id,
        fileName: d.file_name || `${d.file_unique_id}.${ext || "bin"}`,
        mime: d.mime_type,
        fileSize: d.file_size,
        title: undefined,
        performer: undefined,
        duration: undefined,
      };
    }
  }
  return null;
}

export async function handleIncomingAudio(msg: TgMessage) {
  const a = extractIncomingAudio(msg);
  if (!a) return false;
  const chatId = msg.chat.id;
  const c = cfg();
  if (!c.storageChatId) {
    await sendMessage(chatId, "⚠️ STORAGE_CHAT_ID is not configured. Nothing was saved.");
    return true;
  }
  const tidy = () => {
    // Remove the processed incoming message (it is already in the library).
    void deleteMessage(chatId, msg.message_id).catch(() => undefined);
  };

  // 1) Fast duplicate check by Telegram's stable file_unique_id (before any download).
  const [dup] = await db
    .select({ id: tracks.id, title: tracks.title, artist: tracks.artist })
    .from(trackVersions)
    .innerJoin(tracks, eq(tracks.id, trackVersions.trackId))
    .where(and(eq(trackVersions.telegramFileUniqueId, a.fileUniqueId), eq(trackVersions.quality, "original")))
    .limit(1);
  if (dup) {
    await sendMessage(chatId, `♻️ <b>Already in your library</b>\n${esc(dup.title)} — ${esc(dup.artist)}\nTrack ID: <code>${dup.id}</code>\nNothing was uploaded again.`, {
      reply_parameters: { message_id: msg.message_id },
    });
    tidy();
    return true;
  }

  // 2) Near-duplicate by metadata (only when Telegram provided title hints —
  //    documents usually carry none, so the SHA check later still owns those).
  if (a.title) {
    const sim = await findSimilarTrack({ title: a.title, artist: a.performer, durationSec: a.duration });
    if (sim) {
      await sendMessage(
        chatId,
        `♻️ <b>Already in your library</b>\nDuplicate detected — same title, artist and duration already stored as <code>${sim.id}</code> — ${esc(sim.title)} by ${esc(sim.artist)}.\nNothing was uploaded again.`,
        { reply_parameters: { message_id: msg.message_id } },
      );
      return true; // not provably the same bytes → keep the message for the owner
    }
  }

  // 3) Controlled batch limit: never queue an unbounded backlog.
  const pending = await pendingIngestCount();
  if (!canAcceptBatch(pending, c.batchLimit)) {
    await sendMessage(
      chatId,
      `⏳ <b>Batch limit reached</b>\n${pending} upload${pending === 1 ? " is" : "s are"} already in flight (limit ${c.batchLimit}).\nWait for the current batch to finish, then send more — nothing was lost.`,
      { reply_parameters: { message_id: msg.message_id } },
    );
    return true;
  }

  const prefs = await getPrefs();
  const pos = pending + 1;
  const largeNote =
    a.fileSize && a.fileSize > CLOUD_DOWNLOAD_LIMIT && !c.isLocalApi
      ? "\n⚠️ Large file: it will be stored by reference (cloud Bot API cannot re-download files over 20 MB), so a quality version may be unavailable."
      : "";
  const status = await sendMessage(
    chatId,
    `⏳ <b>Received</b> ${esc(a.fileName)}\nQueued for backup${pos > 1 ? ` (#${pos} of batch)` : ""}…${largeNote}`,
    { reply_parameters: { message_id: msg.message_id } },
  );
  await enqueueIngest({
    chatId,
    messageId: msg.message_id,
    statusMsgId: status.message_id,
    kind: a.kind,
    fileId: a.fileId,
    fileUniqueId: a.fileUniqueId,
    fileName: a.fileName,
    mime: a.mime,
    fileSize: a.fileSize,
    tgTitle: a.title,
    tgPerformer: a.performer,
    tgDuration: a.duration,
    quality: prefs.quality,
  });
  return true;
}
