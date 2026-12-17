import { guard, isResponse } from "@/lib/auth";
import { json } from "@/lib/api";
import { enqueueConvert } from "@/lib/jobs";
import { telegramConfigured } from "@/lib/env";
import { getTrack } from "@/telegram_storage/indexer";
import { QUALITY_ORDER, type Quality } from "@/audio_engine/quality";

export const dynamic = "force-dynamic";

/** Ask the server to prepare a quality version (stored as a separate Telegram message). Never replaces the original. */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const g = guard(req, { bucket: "versions", limit: 60 });
  if (isResponse(g)) return g;
  const { id } = await ctx.params;
  const body = (await req.json().catch(() => ({}))) as { quality?: string };
  if (!body.quality || !QUALITY_ORDER.includes(body.quality as Quality)) return json({ error: "bad_quality" }, { status: 400 });
  if (!telegramConfigured()) return json({ error: "telegram_not_configured" }, { status: 409 });
  const t = await getTrack(id);
  if (!t) return json({ error: "not_found" }, { status: 404 });
  const jobId = await enqueueConvert(id, body.quality as Quality);
  return json({ queued: true, jobId }, { status: 202 });
}
