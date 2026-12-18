import { createHash } from "node:crypto";
import { guard, isResponse } from "@/lib/auth";
import { getTrack } from "@/telegram_storage/indexer";
import { getCachedArtwork } from "@/audio_engine/artwork";
import sharp from "sharp";

export const dynamic = "force-dynamic";

/** Sized cover variants (spec §5.1): rows never pull a full-size original. */
const WIDTHS = new Set([96, 256, 512]);

export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const g = guard(req, { bucket: "art", limit: 3000 });
  if (isResponse(g)) return g;
  const { id } = await ctx.params;
  const t = await getTrack(id);
  if (!t?.artworkFileId) return new Response(null, { status: 404 });
  const widthParam = Number(new URL(req.url).searchParams.get("w"));
  const width = WIDTHS.has(widthParam) ? widthParam : null;
  try {
    const buf = await getCachedArtwork(t.id, t.artworkFileId);
    const etag = `W/"${createHash("sha1").update(buf).update(String(width ?? 0)).digest("base64url").slice(0, 24)}"`;
    if (req.headers.get("if-none-match") === etag) return new Response(null, { status: 304, headers: { etag } });
    if (width) {
      const out = await sharp(buf)
        .resize(width, width, { fit: "inside", withoutEnlargement: true })
        .webp({ quality: 80 })
        .toBuffer();
      return new Response(new Uint8Array(out), {
        headers: { "content-type": "image/webp", "cache-control": "private, max-age=86400", etag },
      });
    }
    return new Response(new Uint8Array(buf), {
      headers: { "content-type": "image/jpeg", "cache-control": "private, max-age=86400", etag },
    });
  } catch {
    return new Response(null, { status: 502 });
  }
}
