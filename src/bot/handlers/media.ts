import path from "node:path";
import { cfg } from "@/lib/env";
import { sendMessage, type TgMessage } from "@/lib/telegram";
import { enqueueIngest } from "@/lib/jobs";
import { getPrefs } from "@/telegram_storage/indexer";
import { db } from "@/db";
import { trackVersions, tracks } from "@/db/schema";
import { and, eq } from "drizzle-orm";
import { esc } from "@/lib/format";

const AUDIO_EXT = new Set(["mp3", "flac", "wav", "m4a", "aac", "ogg", "oga", "opus", "aif", "aiff", "wma", "alac", "mp4"]);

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
  // Fast duplicate check by Telegram's stable file_unique_id (before any download).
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
    return true;
  }
  const prefs = await getPrefs();
  const status = await sendMessage(chatId, `⏳ <b>Received</b> ${esc(a.fileName)}\nQueued for backup…`, {
    reply_parameters: { message_id: msg.message_id },
  });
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
