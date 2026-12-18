import { sql } from "drizzle-orm";
import { db } from "@/db";
import { tracks } from "@/db/schema";
import { guard, isResponse } from "@/lib/auth";
import { intParam, json, notModified } from "@/lib/api";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const g = guard(req);
  if (isResponse(g)) return g;
  const url = new URL(req.url);
  const offset = intParam(url, "offset", 0, 1_000_000);
  const limit = Math.max(1, intParam(url, "limit", 40, 100));
  const rows = await db.execute(sql`
    select artist,
           count(*)::int as tracks,
           count(distinct album)::int as albums,
           (array_agg(id order by has_artwork desc))[1] as cover_track,
           bool_or(has_artwork) as has_artwork
    from ${tracks}
    where ${tracks.deletedAt} is null
    group by artist
    order by lower(artist)
    limit ${limit + 1} offset ${offset}`);
  const all = rows.rows as Record<string, unknown>[];
  const data = {
    items: all.slice(0, limit).map((r) => ({
      artist: r.artist,
      tracks: r.tracks,
      albums: r.albums,
      coverTrackId: r.has_artwork ? r.cover_track : null,
    })),
    hasMore: all.length > limit,
  };
  const nm = notModified(req, data);
  if (nm) return nm;
  return json(data);
}
