import { db } from "@/db";
import { tracks } from "@/db/schema";
import { eq } from "drizzle-orm";
import { cfg } from "@/lib/env";
import { deleteMessage, editMessageText, sendMessage, TelegramError } from "@/lib/telegram";
import { esc, fmtBytes, fmtDuration } from "@/lib/format";
import { audit, clearBotState, getBotState, getTrack, getVersions, isTrackId, removeTrackRows, setBotState } from "@/telegram_storage/indexer";
import { scheduleSnapshot } from "@/telegram_storage/recovery";
import { qualityLabel } from "@/telegram_storage/caption";

/**
 * Owner-only, multi-step, single-track permanent deletion.
 * 1) exact Track ID  2) review + first confirmation  3) typed phrase (second confirmation)
 * There is deliberately NO delete-all and NO deletion anywhere in the Mini App.
 */

export async function startDelete(chatId: number) {
  await setBotState(String(chatId), "del_await_id", {}, 5);
  await sendMessage(
    chatId,
    "🗑 <b>Permanent track deletion</b>\n\nSend the <b>exact Track ID</b> (format <code>MC-XXXXXXXX</code>). Only that one track can be affected.\n\nSend /cancel to abort.",
  );
}

export async function handleDeleteText(chatId: number, text: string, state: string, data: Record<string, unknown>) {
  const t = text.trim();
  if (state === "del_await_id") {
    const id = t.toUpperCase();
    if (!isTrackId(id)) {
      await sendMessage(chatId, "That is not a valid Track ID. It looks like <code>MC-7F3K9Q2A</code>. Send /cancel to abort.");
      return;
    }
    const track = await getTrack(id);
    if (!track) {
      await sendMessage(chatId, `No track with ID <code>${esc(id)}</code> exists in the index. Nothing was changed.`);
      return;
    }
    const versions = await getVersions(id);
    const original = versions.find((v) => v.quality === "original");
    const lines = versions.map((v) => `• ${qualityLabel(v.quality)} — ${v.ext.toUpperCase()}, ${fmtBytes(v.sizeBytes)} (msg #${v.telegramMessageId}, ${v.status})`);
    if (track.artworkMessageId) lines.push(`• Artwork (msg #${track.artworkMessageId})`);
    await setBotState(String(chatId), "del_confirm1", { trackId: id }, 5);
    await sendMessage(
      chatId,
      `⚠️ <b>Review before deleting</b>\n\n<b>${esc(track.title)}</b>\n${esc(track.artist)} · ${esc(track.album)}\n${fmtDuration(track.durationSec)} · added ${track.addedAt.toISOString().slice(0, 10)}\nTrack ID: <code>${id}</code>\n\n<b>Telegram messages that will be permanently deleted:</b>\n${lines.join("\n") || "none"}\n\n${original ? "🛡 <b>Protected ORIGINAL copy included</b> — it will be erased too and cannot be restored by this app." : "No original copy is on record."}\n\nThis does not touch any other track.`,
      {
        reply_markup: {
          inline_keyboard: [
            [
              { text: "Continue to final step", callback_data: `del:c1:${id}` },
              { text: "Cancel", callback_data: "del:x" },
            ],
          ],
        },
      },
    );
    return;
  }

  if (state === "del_phrase") {
    const id = String(data.trackId ?? "");
    if (t !== `DELETE ${id}`) {
      await sendMessage(chatId, `Confirmation did not match. Type exactly <code>DELETE ${esc(id)}</code> or send /cancel.`);
      return;
    }
    await executeDelete(chatId, id);
  }
}

export async function handleDeleteCallback(chatId: number, messageId: number | undefined, data: string) {
  if (data === "del:x") {
    await clearBotState(String(chatId));
    if (messageId) await editMessageText(chatId, messageId, "Deletion cancelled. Nothing was changed.").catch(() => undefined);
    return;
  }
  const m = /^del:c1:(MC-[A-Z0-9]{8})$/.exec(data);
  if (!m) return;
  const st = await getBotState(String(chatId));
  if (!st || st.state !== "del_confirm1" || st.data.trackId !== m[1]) {
    await sendMessage(chatId, "This confirmation has expired. Start again with /delete_track.");
    return;
  }
  await setBotState(String(chatId), "del_phrase", { trackId: m[1] }, 3);
  if (messageId) await editMessageText(chatId, messageId, `Final confirmation for <code>${m[1]}</code> requested.`).catch(() => undefined);
  await sendMessage(chatId, `Second confirmation: type exactly\n\n<code>DELETE ${m[1]}</code>\n\nwithin 3 minutes, or send /cancel.`);
}

async function executeDelete(chatId: number, trackId: string) {
  const storage = cfg().storageChatId;
  const track = await getTrack(trackId);
  await clearBotState(String(chatId));
  if (!track) {
    await sendMessage(chatId, "Track no longer exists. Nothing was changed.");
    return;
  }
  const versions = await getVersions(trackId);
  await audit("owner", "track.delete.requested", trackId, { title: track.title, messages: versions.map((v) => v.telegramMessageId) });

  const report: string[] = [];
  let failures = 0;
  const targets: { label: string; msg: number }[] = versions.map((v) => ({ label: qualityLabel(v.quality), msg: v.telegramMessageId }));
  if (track.artworkMessageId) targets.push({ label: "Artwork", msg: track.artworkMessageId });

  for (const t of targets) {
    try {
      await deleteMessage(storage, t.msg);
      report.push(`✅ ${t.label} (msg #${t.msg}) deleted`);
    } catch (e) {
      if (e instanceof TelegramError && /not found/i.test(e.message)) report.push(`➖ ${t.label} (msg #${t.msg}) was already gone`);
      else {
        failures++;
        report.push(`❌ ${t.label} (msg #${t.msg}) NOT deleted: ${esc((e as Error).message)}`);
      }
    }
  }

  if (failures === 0) {
    await removeTrackRows(trackId);
    scheduleSnapshot(5000);
  } else {
    await db.update(tracks).set({ status: "partial" }).where(eq(tracks.id, trackId));
  }
  await audit("owner", failures ? "track.delete.partial" : "track.delete.completed", trackId, { report });
  await sendMessage(
    chatId,
    `🧾 <b>Deletion report</b>\nTrack: <b>${esc(track.title)}</b> (<code>${trackId}</code>)\n\n${report.join("\n")}\n\n${failures ? "Some messages could not be deleted (check that the bot has the “Delete messages” permission in the storage channel). The index entry was kept so you can retry." : "Index updated. Event recorded in the audit log."}`,
  );
}
