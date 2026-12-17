import { eq } from "drizzle-orm";
import { db } from "@/db";
import { trackVersions } from "@/db/schema";
import { guard, isResponse } from "@/lib/auth";
import { getTrack, getPrefs } from "@/telegram_storage/indexer";
import { resolveVersion } from "@/lib/api";
import { openFileStream, TelegramError } from "@/lib/telegram";
import { telegramConfigured } from "@/lib/env";
import { QUALITY_ORDER, type Quality } from "@/audio_engine/quality";

export const dynamic = "force-dynamic";

/**
 * Authenticated audio proxy with HTTP Range support.
 * The bot token and Telegram file ids never reach the browser; audio is streamed, never cached on disk.
 */
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const g = guard(req, { bucket: "stream", limit: 1500 });
  if (isResponse(g)) return g;
  const { id } = await ctx.params;
  if (!telegramConfigured()) return Response.json({ error: "telegram_not_configured" }, { status: 503 });
  const t = await getTrack(id);
  if (!t) return Response.json({ error: "not_found" }, { status: 404 });

  const qp = new URL(req.url).searchParams.get("quality");
  const requested = (qp && QUALITY_ORDER.includes(qp as Quality) ? (qp as Quality) : (await getPrefs()).quality) ?? null;
  const version = await resolveVersion(t, requested);
  if (!version) return Response.json({ error: "unavailable", detail: "No stored copy is available. Run recovery." }, { status: 404 });

  try {
    const s = await openFileStream(version.telegramFileId, req.headers.get("range"), version.sizeBytes);
    return new Response(s.body, {
      status: s.status,
      headers: {
        ...s.headers,
        "content-type": version.mime,
        "cache-control": "private, no-store",
        "x-served-quality": version.quality,
        "x-content-type-options": "nosniff",
      },
    });
  } catch (e) {
    // "file is too big" (cloud Bot API, >20 MB) means the copy exists but cannot be served: not "missing".
    if (e instanceof TelegramError && e.code === 400 && !/too big/i.test(e.message)) {
      await db.update(trackVersions).set({ status: "missing" }).where(eq(trackVersions.id, version.id));
    }
    return Response.json(
      { error: "telegram_unavailable", detail: (e as Error).message, recovery: "Open /backup in the bot or Settings → Recovery." },
      { status: 502 },
    );
  }
}
