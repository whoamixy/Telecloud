/**
 * Central, server-only configuration. Secrets are read from process.env at call time
 * and are never exposed to the browser bundle.
 */
export function cfg() {
  const apiBase = (process.env.TELEGRAM_API_BASE || "https://api.telegram.org").replace(/\/+$/, "");
  return {
    botToken: process.env.TELEGRAM_BOT_TOKEN || "",
    ownerId: process.env.OWNER_TELEGRAM_ID || "",
    storageChatId: process.env.STORAGE_CHAT_ID || "",
    webhookSecret: process.env.TELEGRAM_WEBHOOK_SECRET || "",
    sessionSecret: process.env.SESSION_SECRET || "",
    publicUrl: (process.env.PUBLIC_BASE_URL || "").replace(/\/+$/, ""),
    apiBase,
    // Local Bot API Server (`telegram-bot-api --local`) returns absolute file paths.
    isLocalApi: apiBase !== "https://api.telegram.org",
    localFilesDir: process.env.TELEGRAM_LOCAL_FILES_DIR || "",
    tmpDir: process.env.TMP_PROCESSING_DIR || "",
    ffmpegPath: process.env.FFMPEG_PATH || "ffmpeg",
    // Dev-only preview auth. Automatically disabled as soon as a bot token is configured.
    allowDevAuth: process.env.ALLOW_DEV_AUTH === "true" && !process.env.TELEGRAM_BOT_TOKEN,
    maxDownloadBytes: Number(process.env.MAX_DOWNLOAD_BYTES || 0),
  };
}

export function telegramConfigured() {
  const c = cfg();
  return Boolean(c.botToken && c.ownerId && c.storageChatId);
}

export function configStatus() {
  const c = cfg();
  return {
    botToken: Boolean(c.botToken),
    ownerId: Boolean(c.ownerId),
    storageChannel: Boolean(c.storageChatId),
    webhookSecret: Boolean(c.webhookSecret),
    sessionSecret: Boolean(c.sessionSecret),
    publicUrl: Boolean(c.publicUrl),
    localBotApi: c.isLocalApi,
  };
}
