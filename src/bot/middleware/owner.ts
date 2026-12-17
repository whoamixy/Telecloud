import { cfg } from "@/lib/env";
import { sendMessage } from "@/lib/telegram";

/** Numeric Telegram user id comparison only — usernames are never used for authorization. */
export function isOwner(userId: number | string | undefined | null) {
  const owner = cfg().ownerId;
  return Boolean(owner) && userId != null && String(userId) === owner;
}

const notified = new Map<number, number>();

export async function rejectStranger(chatId: number) {
  // At most one polite reply per chat per hour; everything else is silently dropped.
  const last = notified.get(chatId) ?? 0;
  if (Date.now() - last > 3600_000) {
    if (notified.size > 1000) notified.clear();
    notified.set(chatId, Date.now());
    await sendMessage(chatId, "🔒 This is a private music cloud. Access is limited to its owner.").catch(() => undefined);
  }
}
