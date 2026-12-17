import fs from "node:fs";
import path from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { cfg } from "./env";

export class TelegramError extends Error {
  constructor(
    message: string,
    public code?: number,
    public retryAfter?: number,
  ) {
    super(message);
  }
}

type TgResponse<T> = { ok: true; result: T } | { ok: false; description: string; error_code: number; parameters?: { retry_after?: number } };

export type TgMessage = {
  message_id: number;
  date: number;
  chat: { id: number; type: string };
  from?: { id: number; first_name?: string; username?: string };
  text?: string;
  caption?: string;
  audio?: TgAudio;
  document?: TgDocument;
  photo?: { file_id: string; file_unique_id: string; width: number; height: number; file_size?: number }[];
  forward_origin?: unknown;
  pinned_message?: TgMessage;
};
export type TgAudio = {
  file_id: string;
  file_unique_id: string;
  duration: number;
  performer?: string;
  title?: string;
  file_name?: string;
  mime_type?: string;
  file_size?: number;
};
export type TgDocument = {
  file_id: string;
  file_unique_id: string;
  file_name?: string;
  mime_type?: string;
  file_size?: number;
};
export type TgUpdate = {
  update_id: number;
  message?: TgMessage;
  channel_post?: TgMessage;
  callback_query?: {
    id: string;
    from: { id: number };
    message?: TgMessage;
    data?: string;
  };
};

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function url(method: string) {
  const c = cfg();
  return `${c.apiBase}/bot${c.botToken}/${method}`;
}

async function parse<T>(res: Response): Promise<T> {
  let json: TgResponse<T>;
  try {
    json = (await res.json()) as TgResponse<T>;
  } catch {
    throw new TelegramError(`Telegram returned HTTP ${res.status}`, res.status);
  }
  if (!json.ok) throw new TelegramError(json.description, json.error_code, json.parameters?.retry_after);
  return json.result;
}

async function withRetry<T>(fn: () => Promise<T>, tries = 4): Promise<T> {
  let last: unknown;
  for (let i = 0; i < tries; i++) {
    try {
      return await fn();
    } catch (e) {
      last = e;
      if (e instanceof TelegramError) {
        if (e.code === 429) {
          await sleep(((e.retryAfter ?? 2) + 1) * 1000);
          continue;
        }
        if (e.code && e.code >= 400 && e.code < 500) throw e; // permanent
      }
      await sleep(800 * (i + 1));
    }
  }
  throw last;
}

export async function call<T = unknown>(method: string, params: Record<string, unknown> = {}): Promise<T> {
  return withRetry(async () => {
    const res = await fetch(url(method), {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(params),
    });
    return parse<T>(res);
  });
}

async function callMultipart<T>(method: string, build: () => Promise<FormData>): Promise<T> {
  return withRetry(async () => {
    const form = await build();
    const res = await fetch(url(method), { method: "POST", body: form });
    return parse<T>(res);
  });
}

/* ------------------------------- messaging -------------------------------- */

export const sendMessage = (chatId: string | number, text: string, extra: Record<string, unknown> = {}) =>
  call<TgMessage>("sendMessage", {
    chat_id: chatId,
    text,
    parse_mode: "HTML",
    link_preview_options: { is_disabled: true },
    ...extra,
  });

export const editMessageText = (chatId: string | number, messageId: number, text: string, extra: Record<string, unknown> = {}) =>
  call<TgMessage | boolean>("editMessageText", {
    chat_id: chatId,
    message_id: messageId,
    text,
    parse_mode: "HTML",
    link_preview_options: { is_disabled: true },
    ...extra,
  }).catch((e) => {
    if (e instanceof TelegramError && /not modified/i.test(e.message)) return true;
    throw e;
  });

export const answerCallback = (id: string, text?: string) =>
  call("answerCallbackQuery", { callback_query_id: id, text }).catch(() => undefined);

export const deleteMessage = (chatId: string | number, messageId: number) =>
  call<boolean>("deleteMessage", { chat_id: chatId, message_id: messageId });

export const getChat = (chatId: string | number) =>
  call<{ id: number; type: string; title?: string; pinned_message?: TgMessage }>("getChat", { chat_id: chatId });

export const getMe = () => call<{ id: number; username: string; first_name: string }>("getMe");

export const getChatMember = (chatId: string | number, userId: number) =>
  call<{ status: string; can_post_messages?: boolean; can_delete_messages?: boolean; can_pin_messages?: boolean }>(
    "getChatMember",
    { chat_id: chatId, user_id: userId },
  );

/* ---------------------------- storage operations -------------------------- */

/** Re-send an already-known Telegram file into a chat (no re-upload; exact same bytes). */
export function sendByFileId(
  kind: "audio" | "document",
  chatId: string | number,
  fileId: string,
  caption: string,
  extra: Record<string, unknown> = {},
) {
  return call<TgMessage>(kind === "audio" ? "sendAudio" : "sendDocument", {
    chat_id: chatId,
    [kind]: fileId,
    caption,
    disable_notification: true,
    ...extra,
  });
}

/** Upload a local file as a document (streamed lazily from disk via Blob). */
export function sendDocumentFromFile(
  chatId: string | number,
  filePath: string,
  fileName: string,
  caption: string,
  mime: string,
) {
  return callMultipart<TgMessage>("sendDocument", async () => {
    const blob = await fs.openAsBlob(filePath, { type: mime });
    const form = new FormData();
    form.set("chat_id", String(chatId));
    form.set("caption", caption);
    form.set("disable_notification", "true");
    form.set("disable_content_type_detection", "true");
    form.set("document", blob, fileName);
    return form;
  });
}

export function sendPhotoFromFile(chatId: string | number, filePath: string, caption: string) {
  return callMultipart<TgMessage>("sendPhoto", async () => {
    const blob = await fs.openAsBlob(filePath, { type: "image/jpeg" });
    const form = new FormData();
    form.set("chat_id", String(chatId));
    form.set("caption", caption);
    form.set("disable_notification", "true");
    form.set("photo", blob, "artwork.jpg");
    return form;
  });
}

export function sendJsonDocument(chatId: string | number, name: string, data: string, caption: string) {
  return callMultipart<TgMessage>("sendDocument", async () => {
    const form = new FormData();
    form.set("chat_id", String(chatId));
    form.set("caption", caption);
    form.set("disable_notification", "true");
    form.set("document", new Blob([data], { type: "application/json" }), name);
    return form;
  });
}

export function editJsonDocument(chatId: string | number, messageId: number, name: string, data: string, caption: string) {
  return callMultipart<TgMessage | boolean>("editMessageMedia", async () => {
    const form = new FormData();
    form.set("chat_id", String(chatId));
    form.set("message_id", String(messageId));
    form.set("media", JSON.stringify({ type: "document", media: "attach://file", caption }));
    form.set("file", new Blob([data], { type: "application/json" }), name);
    return form;
  });
}

export const pinMessage = (chatId: string | number, messageId: number) =>
  call<boolean>("pinChatMessage", { chat_id: chatId, message_id: messageId, disable_notification: true });

export const forwardMessage = (toChat: string | number, fromChat: string | number, messageId: number) =>
  call<TgMessage>("forwardMessage", {
    chat_id: toChat,
    from_chat_id: fromChat,
    message_id: messageId,
    disable_notification: true,
  });

/* ------------------------------ file access ------------------------------- */

const pathCache = new Map<string, { path: string; size?: number; at: number }>();

export async function getFilePath(fileId: string): Promise<{ path: string; size?: number }> {
  const hit = pathCache.get(fileId);
  if (hit && Date.now() - hit.at < 40 * 60 * 1000) return hit;
  const f = await call<{ file_path?: string; file_size?: number }>("getFile", { file_id: fileId });
  if (!f.file_path) throw new TelegramError("Telegram did not return a file path (file too large for this Bot API server?)");
  if (pathCache.size > 2000) pathCache.clear();
  const entry = { path: f.file_path, size: f.file_size, at: Date.now() };
  pathCache.set(fileId, entry);
  return entry;
}

function resolveLocalPath(filePath: string): string | null {
  const c = cfg();
  if (!c.isLocalApi) return null;
  const candidates = [filePath];
  if (c.localFilesDir) {
    candidates.push(path.join(c.localFilesDir, filePath.replace(/^.*?\/documents\//, "documents/")));
    candidates.push(path.join(c.localFilesDir, filePath));
    // absolute path inside the telegram-bot-api container, mapped onto a shared volume
    candidates.push(path.join(c.localFilesDir, path.basename(path.dirname(filePath)), path.basename(filePath)));
  }
  for (const p of candidates) {
    try {
      if (path.isAbsolute(p) && fs.statSync(p).isFile()) return p;
    } catch {
      /* next */
    }
  }
  return null;
}

/** Download a Telegram file to disk. Returns byte size. `onBytes` reports live progress. */
export async function downloadToFile(
  fileId: string,
  dest: string,
  onBytes?: (got: number, total: number) => void,
): Promise<number> {
  const c = cfg();
  const info = await getFilePath(fileId);
  const local = resolveLocalPath(info.path);
  if (local) {
    await pipeline(fs.createReadStream(local), fs.createWriteStream(dest));
    const size = fs.statSync(dest).size;
    onBytes?.(size, size);
    return size;
  }
  const res = await fetch(`${c.apiBase}/file/bot${c.botToken}/${info.path}`);
  if (!res.ok || !res.body) throw new TelegramError(`Download failed (HTTP ${res.status})`, res.status);
  if (!onBytes) {
    await pipeline(Readable.fromWeb(res.body as never), fs.createWriteStream(dest));
    return fs.statSync(dest).size;
  }
  const total = Number(res.headers.get("content-length") || 0);
  let got = 0;
  const counter = new Transform({
    transform(chunk, _enc, cb) {
      got += (chunk as Buffer).length;
      try {
        onBytes(got, total);
      } catch {
        /* progress must never break the download */
      }
      cb(null, chunk);
    },
  });
  await pipeline(Readable.fromWeb(res.body as never), counter, fs.createWriteStream(dest));
  return fs.statSync(dest).size;
}

/** Cheap existence check: can Telegram still resolve this file id? */
export async function fileReachable(fileId: string): Promise<boolean> {
  return (await checkFileReachable(fileId)) === "ok";
}

export type Reachability = "ok" | "missing" | "transient";

/**
 * Classify a Telegram/file error. `missing` means Telegram definitively says the
 * file is gone (safe to mark a version missing); `transient` means rate limits,
 * 5xx, or network failures — the file may be perfectly fine, so callers must NOT
 * change any state (this previously caused healthy files to be marked missing
 * after a single network blip, breaking playback).
 */
export function classifyFileError(e: unknown): Reachability {
  if (e instanceof TelegramError) {
    if (/too big/i.test(e.message)) return "ok"; // exists, just not downloadable via the cloud Bot API
    if (e.code === 404) return "missing";
    if (e.code === 400 && /not found|wrong file_id|file not found/i.test(e.message)) return "missing";
    return "transient"; // 429 rate limit, 5xx, other 400s
  }
  return "transient"; // fetch failures, unexpected shapes
}

/** Tri-state reachability check used by backup verification. */
export async function checkFileReachable(fileId: string): Promise<Reachability> {
  pathCache.delete(fileId);
  try {
    await getFilePath(fileId);
    return "ok";
  } catch (e) {
    return classifyFileError(e);
  }
}

/** Open a (possibly ranged) stream of a Telegram file for proxying to the authenticated client. */
export async function openFileStream(
  fileId: string,
  range: string | null,
  totalHint: number,
): Promise<{ status: number; headers: Record<string, string>; body: ReadableStream | null }> {
  const c = cfg();
  const info = await getFilePath(fileId);
  const local = resolveLocalPath(info.path);
  if (local) {
    const size = fs.statSync(local).size;
    let start = 0;
    let end = size - 1;
    let status = 200;
    const m = range ? /bytes=(\d*)-(\d*)/.exec(range) : null;
    if (m) {
      if (m[1] === "" && m[2] !== "") {
        start = Math.max(0, size - Number(m[2]));
      } else {
        start = m[1] ? Number(m[1]) : 0;
        end = m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
      }
      if (start > end || start >= size) {
        return { status: 416, headers: { "content-range": `bytes */${size}` }, body: null };
      }
      status = 206;
    }
    const stream = Readable.toWeb(fs.createReadStream(local, { start, end })) as unknown as ReadableStream;
    const headers: Record<string, string> = { "content-length": String(end - start + 1), "accept-ranges": "bytes" };
    if (status === 206) headers["content-range"] = `bytes ${start}-${end}/${size}`;
    return { status, headers, body: stream };
  }
  const res = await fetch(`${c.apiBase}/file/bot${c.botToken}/${info.path}`, {
    headers: range ? { range } : undefined,
  });
  const headers: Record<string, string> = { "accept-ranges": "bytes" };
  const len = res.headers.get("content-length");
  if (len) headers["content-length"] = len;
  const cr = res.headers.get("content-range");
  if (cr) headers["content-range"] = cr;
  // Telegram's cloud file host may ignore Range and return 200 with the whole file; emulate it.
  if (range && res.status === 200 && res.body) {
    const total = Number(len || totalHint || 0);
    const m = /bytes=(\d*)-(\d*)/.exec(range);
    if (m && total) {
      const start = m[1] ? Number(m[1]) : Math.max(0, total - Number(m[2]));
      const end = m[1] && m[2] ? Math.min(Number(m[2]), total - 1) : total - 1;
      const reader = res.body.getReader();
      let skipped = 0;
      let sent = 0;
      const want = end - start + 1;
      const body = new ReadableStream({
        async pull(ctrl) {
          const { done, value } = await reader.read();
          if (done || sent >= want) {
            ctrl.close();
            reader.cancel().catch(() => undefined);
            return;
          }
          let chunk: Uint8Array = value;
          if (skipped < start) {
            const drop = Math.min(chunk.length, start - skipped);
            skipped += drop;
            chunk = chunk.subarray(drop);
          }
          if (chunk.length) {
            const take = chunk.subarray(0, want - sent);
            sent += take.length;
            ctrl.enqueue(take);
          }
        },
        cancel() {
          reader.cancel().catch(() => undefined);
        },
      });
      return {
        status: 206,
        headers: {
          "accept-ranges": "bytes",
          "content-length": String(want),
          "content-range": `bytes ${start}-${end}/${total}`,
        },
        body,
      };
    }
  }
  return { status: res.status, headers, body: res.body };
}

/* --------------------------------- setup ---------------------------------- */

export const OWNER_COMMANDS = [
  { command: "start", description: "Launch Personal Music Cloud" },
  { command: "app", description: "Open Premium Music Player" },
  { command: "upload", description: "Upload Music" },
  { command: "quality", description: "Select Audio Quality" },
  { command: "library", description: "View Music Library" },
  { command: "search", description: "Search Music" },
  { command: "backup", description: "Check Backup Status" },
  { command: "recovery", description: "Recover Library Index" },
  { command: "stats", description: "View Storage Statistics" },
  { command: "delete_track", description: "Owner-only: move ONE track to Trash (passcode-gated)" },
  { command: "trash", description: "List tracks in the Trash" },
  { command: "restore", description: "Restore a track from the Trash" },
  { command: "purge", description: "Owner-only: permanently erase a trashed track (passcode-gated)" },
  { command: "help", description: "View Instructions" },
];

/** Bot tokens look like `123456789:AA-…`. Loose enough for test tokens, strict enough to catch paste damage. */
export const BOT_TOKEN_RE = /^\d+:[A-Za-z0-9_-]+$/;

/**
 * Offline pre-flight check so a bad environment variable fails with an
 * actionable message instead of Telegram's bare `Not Found` (Telegram answers
 * 404 for any URL whose bot-token segment it does not recognize — wrong token,
 * quoted/spaced token, or a TELEGRAM_API_BASE that is not the Bot API).
 */
export function assertBootConfig(c: { botToken: string; ownerId: string }): void {
  if (!BOT_TOKEN_RE.test(c.botToken)) {
    throw new Error(
      `TELEGRAM_BOT_TOKEN is set but malformed — expected "<digits>:<secret>" with no quotes or spaces (length ${c.botToken.length}). Fix the environment variable.`,
    );
  }
  if (!/^\d+$/.test(c.ownerId)) {
    throw new Error(
      `OWNER_TELEGRAM_ID must be a numeric Telegram id (got "${c.ownerId.slice(0, 40)}") — usernames are not accepted.`,
    );
  }
}

/** Adds method/host context to Telegram's unhelpful `Not Found` during boot. Never includes the token. */
export function describeBootApiError(method: string, apiBase: string, e: unknown): Error {
  if (e instanceof TelegramError && e.code === 404) {
    return new Error(
      `Telegram API at ${apiBase} answered 404 Not Found for ${method} — TELEGRAM_BOT_TOKEN is invalid or expired, or TELEGRAM_API_BASE is wrong (cloud API: https://api.telegram.org).`,
    );
  }
  return e instanceof Error ? e : new Error(String(e));
}

/**
 * Registers webhook, command menu and menu button at boot.
 * Returns false when the bot is not configured (nothing to do) — the caller logs that.
 *
 * Every step is attempted even if an earlier one fails (the webhook is what makes
 * the bot respond, so a setMyCommands problem must not leave it unregistered);
 * the first error is thrown afterwards.
 */
export async function configureBot(): Promise<boolean> {
  const c = cfg();
  if (!c.botToken || !c.ownerId) return false;
  assertBootConfig(c);

  const errors: Error[] = [];
  const step = async (method: string, params: Record<string, unknown>) => {
    try {
      await call(method, params);
    } catch (e) {
      if (errors.length === 0) errors.push(describeBootApiError(method, c.apiBase, e));
    }
  };

  // Webhook first: updates only flow once it is registered.
  if (c.publicUrl.startsWith("https://") && c.webhookSecret) {
    await step("setWebhook", {
      url: `${c.publicUrl}/api/telegram/webhook`,
      secret_token: c.webhookSecret,
      allowed_updates: ["message", "callback_query", "channel_post"],
      drop_pending_updates: false,
    });
  }
  // Public scope: nothing is advertised to strangers.
  await step("setMyCommands", { commands: [], scope: { type: "default" } });
  await step("setMyCommands", {
    commands: OWNER_COMMANDS,
    scope: { type: "chat", chat_id: Number(c.ownerId) },
  });
  if (c.publicUrl.startsWith("https://")) {
    await step("setChatMenuButton", {
      chat_id: Number(c.ownerId),
      menu_button: { type: "web_app", text: "Music", web_app: { url: c.publicUrl } },
    });
  }
  if (errors.length > 0) throw errors[0];
  return true;
}
