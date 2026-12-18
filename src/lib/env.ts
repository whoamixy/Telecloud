/**
 * Trim and drop one pair of surrounding quotes. Dashboard pastes (Railway,
 * docker compose, .env editors) frequently wrap values as `"…"` — without this
 * the quotes become part of the Telegram Bot API URL and Telegram answers
 * `404 Not Found`, which surfaced at boot as `[boot] bot configuration failed: Not Found`.
 */
function clean(v: string | undefined): string {
  let s = (v ?? "").trim();
  if (s.length >= 2 && ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'")))) {
    s = s.slice(1, -1).trim();
  }
  return s;
}

/** Railway publishes the app domain as an env var; use it when PUBLIC_BASE_URL is not set. */
function railwayPublicUrl(): string {
  const d = clean(process.env.RAILWAY_PUBLIC_DOMAIN) || clean(process.env.RAILWAY_STATIC_URL);
  if (!d) return "";
  return /^https?:\/\//.test(d) ? d : `https://${d}`;
}

/**
 * Central, server-only configuration. Secrets are read from process.env at call time
 * and are never exposed to the browser bundle.
 */
export function cfg() {
  const apiBase = (clean(process.env.TELEGRAM_API_BASE) || "https://api.telegram.org").replace(/\/+$/, "");
  const botToken = clean(process.env.TELEGRAM_BOT_TOKEN);
  return {
    botToken,
    ownerId: clean(process.env.OWNER_TELEGRAM_ID),
    storageChatId: clean(process.env.STORAGE_CHAT_ID),
    webhookSecret: clean(process.env.TELEGRAM_WEBHOOK_SECRET),
    sessionSecret: clean(process.env.SESSION_SECRET),
    // Optional passcode gate for destructive actions (bot delete/purge, sensitive API).
    // Unset = gate disabled (confirmation steps still apply).
    adminPasscode: clean(process.env.ADMIN_PASSCODE),
    publicUrl: (clean(process.env.PUBLIC_BASE_URL) || railwayPublicUrl()).replace(/\/+$/, ""),
    apiBase,
    // Local Bot API Server (`telegram-bot-api --local`) returns absolute file paths.
    isLocalApi: apiBase !== "https://api.telegram.org",
    localFilesDir: clean(process.env.TELEGRAM_LOCAL_FILES_DIR),
    tmpDir: clean(process.env.TMP_PROCESSING_DIR),
    ffmpegPath: clean(process.env.FFMPEG_PATH) || "ffmpeg",
    // Dev-only preview auth. Automatically disabled as soon as a bot token is configured.
    allowDevAuth: process.env.ALLOW_DEV_AUTH === "true" && !botToken,
    maxDownloadBytes: Number(clean(process.env.MAX_DOWNLOAD_BYTES) || 0),
    // Max ingest jobs queued+processing at once (controlled batch uploads).
    batchLimit: Math.max(1, Number(clean(process.env.BATCH_LIMIT) || 50)),
    // Auto-generate the preferred quality version after ingest. "false" skips it
    // (versions can still be prepared on demand from the app or /quality).
    autoConvert: clean(process.env.AUTO_CONVERT).toLowerCase() !== "false",
    // Hard cap for a single FFmpeg conversion; SIGKILLs beyond it so a stuck
    // encode can never stall the pipeline forever.
    ffmpegTimeoutMs: Math.max(10_000, Number(clean(process.env.FFMPEG_TIMEOUT_MS) || 30 * 60 * 1000)),
  };
}

export function telegramConfigured() {
  const c = cfg();
  return Boolean(c.botToken && c.ownerId && c.storageChatId);
}

/**
 * Diagnostics for the public URL the webhook + Mini App button use.
 * Pure (unit-tested): returns human-readable problems, empty = looks fine.
 * Never include secrets — this only inspects the URL itself.
 */
export function publicUrlProblems(raw: string): string[] {
  if (!raw) {
    return ["is empty — set PUBLIC_BASE_URL (https://…) or expose a Railway public domain; the Mini App button and webhook will not work"];
  }
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return ["is not a valid URL"];
  }
  const out: string[] = [];
  if (u.protocol !== "https:") out.push(`uses ${u.protocol}// — Telegram Mini Apps require https://`);
  const h = u.hostname.toLowerCase();
  if (h === "localhost" || h === "127.0.0.1" || h === "0.0.0.0" || h.endsWith(".local")) {
    out.push(`points at ${u.hostname} — unreachable from Telegram and phones; use the public https:// domain`);
  }
  if (h === "example.com" || h.endsWith(".example.com") || h.endsWith(".example.org") || h.endsWith(".example.net")) {
    out.push("is still the .example placeholder from .env.example — replace it with your real domain");
  }
  if (h.endsWith(".internal")) {
    out.push(`points at the Railway internal host ${u.hostname} — not reachable from the internet`);
  }
  if (u.port && u.port !== "443") {
    out.push(`includes port :${u.port} — the public domain serves TLS on 443; remove the port`);
  }
  return out;
}

/**
 * Warn when PUBLIC_BASE_URL's host differs from Railway's own public domain —
 * the classic way a Mini App button ends up pointing at a hostname that is not
 * routed to this service (Telegram then fails with "This page couldn't load").
 * Pure (unit-tested). Returns null when consistent or not applicable.
 */
export function railwayDomainMismatch(publicUrl: string, railwayDomainRaw: string): string | null {
  const rd = railwayDomainRaw.trim().replace(/^https?:\/\//, "").replace(/\/+$/, "");
  if (!publicUrl || !rd) return null;
  let host = "";
  try {
    host = new URL(publicUrl).hostname;
  } catch {
    return null;
  }
  if (host.toLowerCase() === rd.toLowerCase()) return null;
  return `host ${host} differs from Railway's public domain ${rd} — confirm ${host} is a routed public domain of this service`;
}

export function configStatus() {
  const c = cfg();
  return {
    botToken: Boolean(c.botToken),
    ownerId: Boolean(c.ownerId),
    storageChannel: Boolean(c.storageChatId),
    webhookSecret: Boolean(c.webhookSecret),
    sessionSecret: Boolean(c.sessionSecret),
    adminPasscode: Boolean(c.adminPasscode),
    publicUrl: Boolean(c.publicUrl),
    localBotApi: c.isLocalApi,
    batchLimit: c.batchLimit,
    autoConvert: c.autoConvert,
    ffmpegTimeoutMs: c.ffmpegTimeoutMs,
  };
}
