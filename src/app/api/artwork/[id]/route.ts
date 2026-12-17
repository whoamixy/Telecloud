import { guard, isResponse } from "@/lib/auth";
import { getTrack } from "@/telegram_storage/indexer";
import { getCachedArtwork } from "@/audio_engine/artwork";

export const dynamic = "force-dynamic";

export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const g = guard(req, { bucket: "art", limit: 3000 });
  if (isResponse(g)) return g;
  const { id } = await ctx.params;
  const t = await getTrack(id);
  if (!t?.artworkFileId) return new Response(null, { status: 404 });
  try {
    const buf = await getCachedArtwork(t.id, t.artworkFileId);
    return new Response(new Uint8Array(buf), {
      headers: { "content-type": "image/jpeg", "cache-control": "private, max-age=86400" },
    });
  } catch {
    return new Response(null, { status: 502 });
  }
}
