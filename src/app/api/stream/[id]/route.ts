import { eq } from "drizzle-orm";
import { db } from "@/db";
import { trackVersions } from "@/db/schema";
import { guard, isResponse } from "@/lib/auth";
import { getTrack, getPrefs, refreshTrackStatus } from "@/telegram_storage/indexer";
import { json } from "@/lib/api";
import { streamCandidates } from "@/lib/stream-candidates";
import { openFileStream, classifyFileError, TelegramError } from "@/lib/telegram";
import { cfg, telegramConfigured } from "@/lib/env";
import { QUALITY_ORDER, type Quality } from "@/audio_engine/quality";

export const dynamic = "force-dynamic";

/** File ids are bot-scoped identifiers, never secrets — log a short prefix only. */
const shortFile = (id: string) => `${id.slice(0, 10)}…(${id.length})`;

/**
 * Authenticated audio proxy with HTTP Range support.
 * The bot token and Telegram file ids never reach the browser; audio is streamed, never cached on disk.
 *
 * Diagnostics: every attempt/failure is logged as `[stream] track=… quality=…`
 * with the Telegram error code — never the bot token or full file ids.
 */
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const g = guard(req, { bucket: "stream", limit: 1500 });
  if (isResponse(g)) return g;
  const { id } = await ctx.params;
  if (!telegramConfigured()) return json({ error: "telegram_not_configured" }, { status: 503 });
  const t = await getTrack(id);
  if (!t) return json({ error: "not_found" }, { status: 404 });
  if (t.deletedAt) {
    return json({ error: "not_found", detail: "This track is in the Trash. Restore it in the bot (/restore) to play it." }, { status: 404 });
  }

  const qp = new URL(req.url).searchParams.get("quality");
  const requested = (qp && QUALITY_ORDER.includes(qp as Quality) ? (qp as Quality) : (await getPrefs()).quality) ?? null;
  const versions = await db.select().from(trackVersions).where(eq(trackVersions.trackId, t.id));
  const candidates = streamCandidates(versions, requested, cfg().isLocalApi);
  if (!candidates.length) {
    return json({ error: "unavailable", detail: "No stored copy is available. Run recovery." }, { status: 404 });
  }

  const range = req.headers.get("range");
  const failures: string[] = [];
  for (const [i, version] of candidates.entries()) {
    try {
      const s = await openFileStream(version.telegramFileId, range, version.sizeBytes);
      if (i > 0) {
        console.log(
          `[stream] track=${id} served quality=${version.quality} via fallback after: ${failures.join(" | ")}`,
        );
      }
      return new Response(s.body, {
        status: s.status,
        headers: {
          ...s.headers,
          "content-type": version.mime,
          // Brief private cache: enables instant next-track preload and fast
          // re-seeks (same URL incl. session token). 60s keeps purges/edits
          // effectively immediate; audio never becomes a shared/public cache entry.
          "cache-control": "private, max-age=60",
          "x-served-quality": version.quality,
          "x-content-type-options": "nosniff",
        },
      });
    } catch (e) {
      const msg = (e as Error).message;
      const code = e instanceof TelegramError ? e.code : undefined;
      failures.push(`${version.quality}:${code ?? "?"}:${msg.slice(0, 80)}`);
      console.warn(
        `[stream] track=${id} attempt=${i + 1}/${candidates.length} quality=${version.quality} file=${shortFile(version.telegramFileId)} failed: ${code ?? "-"} ${msg}`,
      );
      // Only a DEFINITIVE "file is gone" marks the copy missing; rate limits and
      // network errors must never hide a healthy file from playback.
      if (classifyFileError(e) === "missing" && version.status !== "missing") {
        await db.update(trackVersions).set({ status: "missing" }).where(eq(trackVersions.id, version.id));
        await refreshTrackStatus(t.id).catch(() => undefined);
      }
    }
  }
  console.error(`[stream] all ${candidates.length} candidates failed track=${id}: ${failures.join(" | ")}`);
  return json(
    {
      error: "telegram_unavailable",
      detail: failures.join(" | ").slice(0, 400),
      recovery: "Open /backup in the bot or Settings → Recovery.",
    },
    { status: 502 },
  );
}
