import crypto from "node:crypto";
import { cfg } from "@/lib/env";
import type { TgUpdate } from "@/lib/telegram";
import { handleUpdate } from "@/bot/main";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const c = cfg();
  const got = req.headers.get("x-telegram-bot-api-secret-token") ?? "";
  const a = Buffer.from(got);
  const b = Buffer.from(c.webhookSecret);
  if (!c.webhookSecret || a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return new Response("forbidden", { status: 403 });
  }
  const update = (await req.json().catch(() => null)) as TgUpdate | null;
  if (!update) return new Response("bad request", { status: 400 });
  // Acknowledge immediately; long work (downloads, FFmpeg) runs in the background worker.
  void handleUpdate(update).catch((e) => console.error("[bot] update failed:", e));
  return Response.json({ ok: true });
}
