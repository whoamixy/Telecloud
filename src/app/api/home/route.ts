import { desc, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { plays, tracks } from "@/db/schema";
import { guard, isResponse } from "@/lib/auth";
import { json, serializeTrack } from "@/lib/api";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const g = guard(req);
  if (isResponse(g)) return g;
  const [added, played, quick, total] = await Promise.all([
    db.select().from(tracks).orderBy(desc(tracks.addedAt)).limit(12),
    db.select().from(tracks).where(sql`${tracks.lastPlayedAt} is not null`).orderBy(desc(tracks.lastPlayedAt)).limit(12),
    db.select().from(tracks).orderBy(sql`random()`).limit(10),
    db.select({ n: sql<number>`count(*)::int` }).from(tracks),
  ]);
  const [lastPlay] = await db
    .select({ t: tracks, p: plays })
    .from(plays)
    .innerJoin(tracks, eq(tracks.id, plays.trackId))
    .orderBy(desc(plays.playedAt), desc(plays.id))
    .limit(1);
  const albums = await db.execute(sql`
    select album, artist, count(*)::int as tracks,
           (array_agg(id order by has_artwork desc, track_no nulls last))[1] as cover_track,
           bool_or(has_artwork) as has_artwork
    from tracks where album <> 'Unknown Album'
    group by album, artist
    order by bool_or(has_artwork) desc, count(*) desc, max(added_at) desc
    limit 10`);
  const cont =
    lastPlay && !lastPlay.p.completed && lastPlay.p.positionSec > 5 && lastPlay.t.durationSec - lastPlay.p.positionSec > 10
      ? { track: serializeTrack(lastPlay.t), positionSec: lastPlay.p.positionSec }
      : null;
  return json({
    total: total[0].n,
    recentlyAdded: added.map(serializeTrack),
    recentlyPlayed: played.map(serializeTrack),
    continueListening: cont,
    quickPlay: quick.map(serializeTrack),
    featuredAlbums: (albums.rows as Record<string, unknown>[]).map((r) => ({
      album: r.album,
      artist: r.artist,
      tracks: r.tracks,
      coverTrackId: r.has_artwork ? r.cover_track : null,
    })),
  });
}
