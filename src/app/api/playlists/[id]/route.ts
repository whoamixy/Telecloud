import { asc, eq } from "drizzle-orm";
import { db } from "@/db";
import { playlists, playlistTracks, tracks } from "@/db/schema";
import { guard, isResponse } from "@/lib/auth";
import { json, serializeTrack } from "@/lib/api";

export const dynamic = "force-dynamic";

export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const g = guard(req);
  if (isResponse(g)) return g;
  const id = Number((await ctx.params).id);
  if (!Number.isInteger(id)) return json({ error: "bad_id" }, { status: 400 });
  const [p] = await db.select().from(playlists).where(eq(playlists.id, id));
  if (!p) return json({ error: "not_found" }, { status: 404 });
  const rows = await db
    .select({ t: tracks })
    .from(playlistTracks)
    .innerJoin(tracks, eq(tracks.id, playlistTracks.trackId))
    .where(eq(playlistTracks.playlistId, id))
    .orderBy(asc(playlistTracks.position));
  return json({ id: p.id, name: p.name, items: rows.map((r) => serializeTrack(r.t)) });
}
