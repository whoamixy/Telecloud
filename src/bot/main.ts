import { cfg } from "@/lib/env";
import { answerCallback, sendMessage, type TgUpdate } from "@/lib/telegram";
import { enqueueConvert } from "@/lib/jobs";
import { type Quality } from "@/audio_engine/quality";
import { clearBotState, getBotState, indexStorageMessage } from "@/telegram_storage/indexer";
import { isOwner, rejectStranger } from "./middleware/owner";
import {
  backupAction,
  cmdApp,
  cmdBackup,
  cmdHelp,
  cmdQuality,
  cmdRecovery,
  cmdSearch,
  cmdStart,
  cmdStats,
  cmdUpload,
  libraryPage,
  setQuality,
  trackById,
} from "./commands";
import { cmdRestore, cmdTrash, handleDeleteCallback, handleDeleteText, startDelete, startPurge } from "./commands/delete";
import { handleIncomingAudio } from "./handlers/media";

const seen = new Set<number>();

export async function handleUpdate(u: TgUpdate) {
  if (seen.has(u.update_id)) return;
  seen.add(u.update_id);
  if (seen.size > 500) seen.delete(seen.values().next().value as number);
  const c = cfg();

  // Live indexing of the storage channel (caption → index). Only from the configured channel.
  if (u.channel_post) {
    if (String(u.channel_post.chat.id) === c.storageChatId) await indexStorageMessage(u.channel_post).catch(() => undefined);
    return;
  }

  if (u.callback_query) {
    const q = u.callback_query;
    const chatId = q.message?.chat.id;
    if (!isOwner(q.from.id) || !chatId) {
      await answerCallback(q.id, "Not authorized");
      return;
    }
    await answerCallback(q.id);
    const data = q.data ?? "";
    const mid = q.message?.message_id;
    if (data.startsWith("q:")) await setQuality(chatId, mid, data.slice(2) as Quality);
    else if (data.startsWith("lib:")) await libraryPage(chatId, Math.max(0, Number(data.slice(4)) || 0), mid);
    else if (data === "bk:verify") await backupAction(chatId, "verify");
    else if (data === "bk:retry") await backupAction(chatId, "retry");
    else if (data.startsWith("cv:")) {
      const [, id, quality] = data.split(":");
      const t = await trackById(id);
      if (t && ["low", "high", "lossless", "hifi"].includes(quality)) {
        await enqueueConvert(id, quality as Quality, chatId);
        await sendMessage(chatId, `⏳ Preparing <b>${quality}</b> version for <code>${id}</code>…`);
      }
    } else if (data.startsWith("del:")) await handleDeleteCallback(chatId, mid, data);
    return;
  }

  const msg = u.message;
  if (!msg) return;
  const chatId = msg.chat.id;
  if (msg.chat.type !== "private" || !msg.from) return;
  if (!isOwner(msg.from.id)) {
    await rejectStranger(chatId);
    return;
  }

  const text = msg.text?.trim();
  if (text?.startsWith("/")) {
    const [rawCmd, ...rest] = text.split(/\s+/);
    const cmd = rawCmd.slice(1).split("@")[0].toLowerCase();
    const arg = rest.join(" ");
    if (cmd !== "cancel") await clearBotState(String(chatId));
    switch (cmd) {
      case "start":
        return cmdStart(chatId);
      case "app":
        return cmdApp(chatId);
      case "upload":
        return cmdUpload(chatId);
      case "quality":
        return cmdQuality(chatId);
      case "library":
        return libraryPage(chatId, 0);
      case "search":
        return cmdSearch(chatId, arg);
      case "backup":
        return cmdBackup(chatId);
      case "recovery":
        return cmdRecovery(chatId);
      case "stats":
        return cmdStats(chatId);
      case "delete_track":
        return startDelete(chatId);
      case "trash":
        return cmdTrash(chatId);
      case "restore":
        return cmdRestore(chatId, arg);
      case "purge":
        return startPurge(chatId);
      case "help":
        return cmdHelp(chatId);
      case "cancel":
        await clearBotState(String(chatId));
        return void (await sendMessage(chatId, "Cancelled. Nothing was changed."));
      default:
        return void (await sendMessage(chatId, "Unknown command. Try /help."));
    }
  }

  if (await handleIncomingAudio(msg)) return;

  if (text) {
    const st = await getBotState(String(chatId));
    if (st?.state === "await_search") {
      await clearBotState(String(chatId));
      return cmdSearch(chatId, text);
    }
    if (st && /^(del_|purge_|restore_)/.test(st.state)) return handleDeleteText(chatId, text, st.state, st.data);
    return void (await sendMessage(chatId, "Send me an audio file to back it up, or use /help."));
  }
}
