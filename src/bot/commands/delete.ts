import { db } from "@/db";
import { tracks } from "@/db/schema";
import { eq, isNotNull, desc } from "drizzle-orm";
import { cfg } from "@/lib/env";
import { checkAdminPasscode } from "@/lib/auth";
import { deleteMessage, editMessageText, sendMessage, TelegramError } from "@/lib/telegram";
import { esc, fmtBytes, fmtDuration } from "@/lib/format";
import { audit, clearBotState, getBotState, getTrack, getVersions, isTrackId, removeTrackRows, setBotState } from "@/telegram_storage/indexer";
import { scheduleSnapshot } from "@/telegram_storage/recovery";
import { qualityLabel } from "@/telegram_storage/caption";

/**
 * Owner-only, passcode-gated, multi-step deletion safety:
 *
 *  /delete_track → [passcode] → review → typed phrase  → SOFT delete (Trash)
 *  /restore      → brings a trashed track back (non-destructive)
 *  /purge        → [passcode] → typed phrase           → PERMANENT erase
 *  /trash        → lists trashed tracks
 *
 * Soft-delete hides the track from every listing but leaves its Telegram
 * messages untouched, so nothing is lost until an explicit purge. Every step
 * (including denied passcodes) is written to the audit log.
 * There is deliberately NO delete-all and NO deletion anywhere in the Mini App.
 */

const armed = () => Boolean(cfg().adminPasscode);

async function askPasscode(chatId: number, action: "deletion" | "purge", state: string, trackId: string) {
  await setBotState(String(chatId), state, { trackId }, 5);
  await sendMessage(
    chatId,
    `🔐 <b>Passcode required for ${action}.</b>\n\nSend the admin passcode to continue, or send /cancel to abort.`,
  );
}

async function rejectPasscode(chatId: number, action: "deletion" | "purge", trackId: string) {
  await audit("owner", "access.denied", trackId || null, { action, reason: "bad_passcode" });
  await clearBotState(String(chatId));
  await sendMessage(
    chatId,
    `❌ Passcode rejected. The ${action} was aborted — nothing was changed. Start again with ${action === "purge" ? "/purge" : "/delete_track"}.`,
  );
}

/* --------------------------------- delete ---------------------------------- */

export async function startDelete(chatId: number) {
  await setBotState(String(chatId), "del_await_id", {}, 5);
  await sendMessage(
    chatId,
    "🗑 <b>Track deletion (moves to Trash first)</b>\n\nSend the <b>exact Track ID</b> (format <code>MC-XXXXXXXX</code>). Only that one track can be affected.\n\nStep 1 of the protected flow — the track is moved to Trash (recoverable with /restore); permanent erase is a separate /purge step.\n\nSend /cancel to abort.",
  );
}

async function showReview(chatId: number, id: string) {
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
    `⚠️ <b>Review before deleting</b>\n\n<b>${esc(track.title)}</b>\n${esc(track.artist)} · ${esc(track.album)}\n${fmtDuration(track.durationSec)} · added ${track.addedAt.toISOString().slice(0, 10)}\nTrack ID: <code>${id}</code>\n\n<b>Telegram messages (kept for now — this is a soft delete):</b>\n${lines.join("\n") || "none"}\n\n${original ? "🛡 <b>Protected ORIGINAL copy included</b> — it stays in storage until you run /purge." : "No original copy is on record."}\n\nConfirming moves <b>only this track</b> to the Trash (hidden from the library, fully recoverable with /restore).`,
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
    if (track.deletedAt) {
      await sendMessage(chatId, `<code>${esc(id)}</code> is already in the Trash. Use /restore ${esc(id)} to bring it back.`);
      return;
    }
    if (armed()) return askPasscode(chatId, "deletion", "del_passcode", id);
    return showReview(chatId, id);
  }

  if (state === "del_passcode") {
    const id = String(data.trackId ?? "");
    if (!checkAdminPasscode(t)) return rejectPasscode(chatId, "deletion", id);
    return showReview(chatId, id);
  }

  if (state === "del_phrase") {
    const id = String(data.trackId ?? "");
    if (t !== `DELETE ${id}`) {
      await sendMessage(chatId, `Confirmation did not match. Type exactly <code>DELETE ${esc(id)}</code> or send /cancel.`);
      return;
    }
    await executeSoftDelete(chatId, id);
  }

  /* --------------------------------- purge --------------------------------- */

  if (state === "purge_await_id") {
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
    if (!track.deletedAt) {
      await sendMessage(chatId, `<code>${esc(id)}</code> is not in the Trash. Use /delete_track first (soft delete), then /purge.`);
      return;
    }
    if (armed()) return askPasscode(chatId, "purge", "purge_passcode", id);
    return showPurgeReview(chatId, id);
  }

  if (state === "purge_passcode") {
    const id = String(data.trackId ?? "");
    if (!checkAdminPasscode(t)) return rejectPasscode(chatId, "purge", id);
    return showPurgeReview(chatId, id);
  }

  if (state === "purge_phrase") {
    const id = String(data.trackId ?? "");
    if (t !== `PURGE ${id}`) {
      await sendMessage(chatId, `Confirmation did not match. Type exactly <code>PURGE ${esc(id)}</code> or send /cancel.`);
      return;
    }
    await executePurge(chatId, id);
  }

  /* -------------------------------- restore -------------------------------- */

  if (state === "restore_await_id") {
    await clearBotState(String(chatId));
    await restoreTrack(chatId, t.toUpperCase());
  }
}

async function showPurgeReview(chatId: number, id: string) {
  const track = await getTrack(id);
  if (!track) {
    await clearBotState(String(chatId));
    await sendMessage(chatId, `No track with ID <code>${esc(id)}</code> exists. Nothing was changed.`);
    return;
  }
  const versions = await getVersions(id);
  await setBotState(String(chatId), "purge_phrase", { trackId: id }, 3);
  await sendMessage(
    chatId,
    `🧨 <b>Permanent purge</b>\n\n<b>${esc(track.title)}</b> (<code>${id}</code>) is in the Trash.\nThis will <b>permanently delete</b> ${versions.length} stored message${versions.length === 1 ? "" : "s"}${track.artworkMessageId ? " + artwork" : ""} from the storage channel. <b>This cannot be undone by this app.</b>\n\nSecond confirmation: type exactly\n\n<code>PURGE ${id}</code>\n\nwithin 3 minutes, or send /cancel.`,
  );
}

/* ------------------------------- soft delete ------------------------------- */

async function executeSoftDelete(chatId: number, trackId: string) {
  const track = await getTrack(trackId);
  await clearBotState(String(chatId));
  if (!track) {
    await sendMessage(chatId, "Track no longer exists. Nothing was changed.");
    return;
  }
  if (track.deletedAt) {
    await sendMessage(chatId, `<code>${esc(trackId)}</code> is already in the Trash. Nothing was changed.`);
    return;
  }
  await audit("owner", "track.delete.requested", trackId, { title: track.title, mode: "soft" });
  await db.update(tracks).set({ deletedAt: new Date() }).where(eq(tracks.id, trackId));
  await audit("owner", "track.delete.soft", trackId, { title: track.title });
  scheduleSnapshot(2000); // persist the Trash state in the pinned catalog snapshot
  await sendMessage(
    chatId,
    `🗑 <b>Moved to Trash</b>\nTrack: <b>${esc(track.title)}</b> (<code>${trackId}</code>)\n\nHidden from the library and the app; its Telegram files are <b>untouched</b> in the storage channel.\n• /restore ${trackId} — bring it back\n• /purge ${trackId} — permanently erase it (separate, passcode-gated step)\n\nEvent recorded in the audit log.`,
  );
}

/* ---------------------------------- purge ---------------------------------- */

async function executePurge(chatId: number, trackId: string) {
  const storage = cfg().storageChatId;
  const track = await getTrack(trackId);
  await clearBotState(String(chatId));
  if (!track) {
    await sendMessage(chatId, "Track no longer exists. Nothing was changed.");
    return;
  }
  if (!track.deletedAt) {
    await sendMessage(chatId, `<code>${esc(trackId)}</code> is not in the Trash. Use /delete_track first. Nothing was changed.`);
    return;
  }
  const versions = await getVersions(trackId);
  await audit("owner", "track.delete.purge.requested", trackId, { title: track.title, messages: versions.map((v) => v.telegramMessageId) });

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
  await audit("owner", failures ? "track.delete.purge.partial" : "track.delete.purge", trackId, { report });
  await sendMessage(
    chatId,
    `🧾 <b>Purge report</b>\nTrack: <b>${esc(track.title)}</b> (<code>${trackId}</code>)\n\n${report.join("\n")}\n\n${failures ? "Some messages could not be deleted (check that the bot has the “Delete messages” permission in the storage channel). The index entry was kept so you can retry." : "Index updated. Event recorded in the audit log."}`,
  );
}

/* --------------------------------- restore --------------------------------- */

async function restoreTrack(chatId: number, trackId: string) {
  if (!isTrackId(trackId)) {
    await sendMessage(chatId, "That is not a valid Track ID. It looks like <code>MC-7F3K9Q2A</code>.");
    return;
  }
  const track = await getTrack(trackId);
  if (!track) {
    await sendMessage(chatId, `No track with ID <code>${esc(trackId)}</code> exists in the index.`);
    return;
  }
  if (!track.deletedAt) {
    await sendMessage(chatId, `<code>${esc(trackId)}</code> is not in the Trash — it is already in your library.`);
    return;
  }
  await db.update(tracks).set({ deletedAt: null }).where(eq(tracks.id, trackId));
  await audit("owner", "track.restore", trackId, { title: track.title });
  scheduleSnapshot(2000);
  await sendMessage(chatId, `♻️ <b>Restored</b> — <b>${esc(track.title)}</b> (<code>${trackId}</code>) is back in your library.`);
}

export async function cmdRestore(chatId: number, idArg: string) {
  const id = idArg.trim().toUpperCase();
  if (id) return restoreTrack(chatId, id);
  await setBotState(String(chatId), "restore_await_id", {}, 5);
  await sendMessage(chatId, "♻️ Send the <b>Track ID</b> to restore from the Trash (or /cancel).");
}

export async function cmdTrash(chatId: number) {
  const rows = await db
    .select()
    .from(tracks)
    .where(isNotNull(tracks.deletedAt))
    .orderBy(desc(tracks.deletedAt))
    .limit(10);
  await sendMessage(
    chatId,
    rows.length
      ? `🗑 <b>Trash</b> · ${rows.length} track${rows.length === 1 ? "" : "s"} (newest first)\n\n${rows
          .map((t) => `• <b>${esc(t.title)}</b> — ${esc(t.artist)}\n  <code>${t.id}</code> · trashed ${t.deletedAt?.toISOString().slice(0, 16).replace("T", " ")}Z`)
          .join("\n")}\n\n/restore &lt;Track ID&gt; brings one back · /purge &lt;Track ID&gt; erases permanently.`
      : "🗑 The Trash is empty.",
  );
}

export async function startPurge(chatId: number) {
  await setBotState(String(chatId), "purge_await_id", {}, 5);
  await sendMessage(
    chatId,
    "🧨 <b>Permanent purge</b>\n\nSend the <b>Track ID of a trashed track</b> (format <code>MC-XXXXXXXX</code>). The track must be in the Trash first (/delete_track).\n\nThis permanently erases its messages from the storage channel and cannot be undone by this app.\n\nSend /cancel to abort.",
  );
}

/* -------------------------------- callbacks -------------------------------- */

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
