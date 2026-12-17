import crypto from "node:crypto";
import { cfg } from "./env";

const SESSION_TTL_SEC = 60 * 60 * 12;
const INITDATA_MAX_AGE_SEC = 60 * 60 * 24;

function b64u(buf: Buffer | string) {
  return Buffer.from(buf).toString("base64url");
}

function sessionKey() {
  const c = cfg();
  // Derive a key that is bound to the bot token so rotating either invalidates sessions.
  return crypto
    .createHash("sha256")
    .update(`pmc-session|${c.sessionSecret}|${c.botToken}|${c.ownerId}`)
    .digest();
}

export type TelegramUser = { id: number; first_name?: string; username?: string };

/**
 * Validates Telegram Mini App initData per
 * https://core.telegram.org/bots/webapps#validating-data-received-via-the-mini-app
 */
export function validateInitData(
  initData: string,
  botToken: string,
  now = Date.now(),
): { ok: true; user: TelegramUser } | { ok: false; reason: string } {
  if (!initData || !botToken) return { ok: false, reason: "missing" };
  const params = new URLSearchParams(initData);
  const hash = params.get("hash");
  if (!hash) return { ok: false, reason: "no-hash" };
  params.delete("hash");
  const dcs = [...params.entries()]
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([k, v]) => `${k}=${v}`)
    .join("\n");
  const secret = crypto.createHmac("sha256", "WebAppData").update(botToken).digest();
  const calc = crypto.createHmac("sha256", secret).update(dcs).digest("hex");
  const a = Buffer.from(calc, "hex");
  let b: Buffer;
  try {
    b = Buffer.from(hash, "hex");
  } catch {
    return { ok: false, reason: "bad-hash" };
  }
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return { ok: false, reason: "bad-signature" };
  const authDate = Number(params.get("auth_date") || 0);
  if (!authDate || now / 1000 - authDate > INITDATA_MAX_AGE_SEC) return { ok: false, reason: "expired" };
  try {
    const user = JSON.parse(params.get("user") || "null") as TelegramUser | null;
    if (!user || typeof user.id !== "number") return { ok: false, reason: "no-user" };
    return { ok: true, user };
  } catch {
    return { ok: false, reason: "bad-user" };
  }
}

export function signSession(userId: string, now = Date.now()) {
  const payload = b64u(JSON.stringify({ u: userId, exp: Math.floor(now / 1000) + SESSION_TTL_SEC }));
  const sig = crypto.createHmac("sha256", sessionKey()).update(payload).digest("base64url");
  return `${payload}.${sig}`;
}

export function verifySession(token: string | null | undefined, now = Date.now()): string | null {
  if (!token) return null;
  const [payload, sig] = token.split(".");
  if (!payload || !sig) return null;
  const expected = crypto.createHmac("sha256", sessionKey()).update(payload).digest("base64url");
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, "base64url").toString()) as { u: string; exp: number };
    if (data.exp * 1000 < now) return null;
    const c = cfg();
    if (c.allowDevAuth) return data.u === "dev" ? data.u : c.ownerId && data.u === c.ownerId ? data.u : null;
    if (!c.ownerId || data.u !== c.ownerId) return null;
    return data.u;
  } catch {
    return null;
  }
}

export const SESSION_COOKIE = "pmc_session";
export const SESSION_MAX_AGE = SESSION_TTL_SEC;

function readCookie(req: Request, name: string) {
  const header = req.headers.get("cookie") || "";
  for (const part of header.split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k === name) return decodeURIComponent(v.join("="));
  }
  return null;
}

/** Returns the authenticated owner id or null. Accepts Bearer header, cookie, or ?s= (for <audio>/<img>). */
export function authenticate(req: Request): string | null {
  const auth = req.headers.get("authorization");
  let token: string | null = null;
  if (auth?.startsWith("Bearer ")) token = auth.slice(7);
  if (!token) token = readCookie(req, SESSION_COOKIE);
  if (!token) {
    try {
      token = new URL(req.url).searchParams.get("s");
    } catch {
      token = null;
    }
  }
  return verifySession(token);
}

/* ------------------------- destructive-action passcode --------------------- */

/**
 * Constant-time check for the optional ADMIN_PASSCODE gate that protects
 * destructive actions (bot delete/purge, sensitive API endpoints).
 * Returns true when the gate is disabled (ADMIN_PASSCODE unset).
 */
export function checkAdminPasscode(input: string | null | undefined): boolean {
  const required = cfg().adminPasscode;
  if (!required) return true;
  if (input === null || input === undefined) return false;
  const a = Buffer.from(String(input));
  const b = Buffer.from(required);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

/**
 * Guard for sensitive API endpoints. Returns null when the request may proceed,
 * otherwise a 403 Response (never reveals whether the passcode is merely wrong
 * or missing). Callers should audit the denial.
 */
export function requireAdminPasscode(req: Request): Response | null {
  if (!cfg().adminPasscode) return null;
  const got = req.headers.get("x-admin-passcode") ?? "";
  if (checkAdminPasscode(got)) return null;
  return Response.json(
    { error: "passcode_required", detail: "Wrong or missing x-admin-passcode header." },
    { status: 403 },
  );
}

/* ------------------------------ rate limiting ----------------------------- */

type Bucket = { tokens: number; at: number };
const buckets = new Map<string, Bucket>();

export function rateLimit(key: string, perMinute: number, now = Date.now()) {
  const b = buckets.get(key) ?? { tokens: perMinute, at: now };
  b.tokens = Math.min(perMinute, b.tokens + ((now - b.at) / 60000) * perMinute);
  b.at = now;
  if (buckets.size > 5000) buckets.clear();
  if (b.tokens < 1) {
    buckets.set(key, b);
    return false;
  }
  b.tokens -= 1;
  buckets.set(key, b);
  return true;
}

export function clientIp(req: Request) {
  return req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
}

/**
 * Standard guard for every private API route. Returns an owner id or a ready-made error Response.
 */
export function guard(req: Request, opts: { limit?: number; bucket?: string } = {}): { owner: string } | Response {
  const owner = authenticate(req);
  if (!owner) {
    if (!rateLimit(`unauth:${clientIp(req)}`, 30)) return Response.json({ error: "rate_limited" }, { status: 429 });
    return Response.json({ error: "unauthorized" }, { status: 401 });
  }
  if (!rateLimit(`api:${owner}:${opts.bucket ?? "default"}`, opts.limit ?? 600)) {
    return Response.json({ error: "rate_limited" }, { status: 429 });
  }
  return { owner };
}

export function isResponse(x: unknown): x is Response {
  return x instanceof Response;
}
