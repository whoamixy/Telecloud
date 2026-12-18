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
  const limit = Math.max(1, intParam(url, "limit", 30, 100));
  const artist = url.searchParams.get("artist");
  const filter = artist
    ? sql`where ${tracks.deletedAt} is null and ${tracks.artist} = ${artist}`
    : sql`where ${tracks.deletedAt} is null`;
  const rows = await db.execute(sql`
    select album, artist,
           count(*)::int as tracks,
           min(year) as year,
           (array_agg(id order by has_artwork desc, track_no nulls last))[1] as cover_track,
           bool_or(has_artwork) as has_artwork,
           coalesce(sum(duration_sec),0)::float8 as duration
    from ${tracks}
    ${filter}
    group by album, artist
    order by lower(album), lower(artist)
    limit ${limit + 1} offset ${offset}`);
  const all = rows.rows as Record<string, unknown>[];
  const items = all.slice(0, limit).map((r) => ({
    album: r.album,
    artist: r.artist,
    tracks: r.tracks,
    year: r.year,
    coverTrackId: r.has_artwork ? r.cover_track : null,
    durationSec: r.duration,
  }));
  const data = { items, hasMore: all.length > limit };
  const nm = notModified(req, data);
  if (nm) return nm;
  return json(data);
}
