import { cfg } from "@/lib/env";
import {
  call,
  fileReachable,
  sendByFileId,
  sendDocumentFromFile,
  sendPhotoFromFile,
  type TgMessage,
} from "@/lib/telegram";
import { buildArtworkCaption, buildCaption, type CaptionTrack, type CaptionVersion } from "./caption";

export type StoredFile = {
  messageId: number;
  fileId: string;
  fileUniqueId: string;
  size: number;
  verified: boolean;
};

function extractFile(msg: TgMessage) {
  const f = msg.document ?? msg.audio;
  if (!f) throw new Error("Telegram accepted the message but returned no file — not marking as stored");
  return f;
}

async function finalize(msg: TgMessage, track: CaptionTrack, version: CaptionVersion): Promise<StoredFile> {
  const file = extractFile(msg);
  const storage = cfg().storageChatId;
  // Telegram confirmed the message → flip the human-readable status to VERIFIED.
  await call("editMessageCaption", {
    chat_id: storage,
    message_id: msg.message_id,
    caption: buildCaption(track, { ...version, sizeBytes: file.file_size ?? version.sizeBytes }, "VERIFIED"),
  }).catch(() => undefined);
  const verified = await fileReachable(file.file_id);
  return {
    messageId: msg.message_id,
    fileId: file.file_id,
    fileUniqueId: file.file_unique_id,
    size: file.file_size ?? version.sizeBytes ?? 0,
    verified,
  };
}

/**
 * Save the ORIGINAL to the storage channel as an independent message.
 * Preferred: re-send by file_id (identical bytes, no re-upload). Fallback: upload from disk.
 */
export async function storeOriginal(
  track: CaptionTrack,
  version: CaptionVersion,
  incoming: { kind: "audio" | "document"; fileId: string },
  localPath: string | null,
  mime: string,
): Promise<StoredFile> {
  const storage = cfg().storageChatId;
  const caption = buildCaption(track, version, "PENDING");
  let msg: TgMessage;
  try {
    msg = await sendByFileId(incoming.kind, storage, incoming.fileId, caption);
  } catch (e) {
    if (!localPath) throw e;
    msg = await sendDocumentFromFile(storage, localPath, track.originalFilename, caption, mime);
  }
  return finalize(msg, track, version);
}

/** Save a generated quality version as its own message. */
export async function storeGenerated(
  track: CaptionTrack,
  version: CaptionVersion,
  localPath: string,
  fileName: string,
  mime: string,
): Promise<StoredFile> {
  const msg = await sendDocumentFromFile(cfg().storageChatId, localPath, fileName, buildCaption(track, version, "PENDING"), mime);
  return finalize(msg, track, version);
}

export async function storeArtwork(trackId: string, jpegPath: string) {
  const msg = await sendPhotoFromFile(cfg().storageChatId, jpegPath, buildArtworkCaption(trackId));
  const best = msg.photo?.[msg.photo.length - 1];
  if (!best) throw new Error("Telegram returned no photo");
  return { messageId: msg.message_id, fileId: best.file_id };
}
