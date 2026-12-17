import { sql } from "drizzle-orm";
import { db } from "@/db";
import { playlists } from "@/db/schema";
import { guard, isResponse } from "@/lib/auth";
import { json } from "@/lib/api";
import { scheduleSnapshot } from "@/telegram_storage/recovery";
import { telegramConfigured } from "@/lib/env";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const g = guard(req);
  if (isResponse(g)) return g;
  const rows = await db.execute(sql`
    select p.id, p.name, p.created_at,
           (select count(*)::int from playlist_tracks pt where pt.playlist_id = p.id) as tracks,
           (select coalesce(sum(t.duration_sec),0)::float8 from playlist_tracks pt join tracks t on t.id = pt.track_id where pt.playlist_id = p.id) as duration,
           (select coalesce(json_agg(c.track_id), '[]'::json) from (
              select pt.track_id from playlist_tracks pt join tracks t on t.id = pt.track_id
              where pt.playlist_id = p.id and t.has_artwork order by pt.position limit 4) c) as covers
    from playlists p order by p.created_at desc`);
  return json({
    items: (rows.rows as Record<string, unknown>[]).map((r) => ({
      id: r.id,
      name: r.name,
      tracks: r.tracks,
      durationSec: r.duration,
      covers: r.covers,
    })),
  });
}

export async function POST(req: Request) {
  const g = guard(req);
  if (isResponse(g)) return g;
  const body = (await req.json().catch(() => ({}))) as { name?: string };
  const name = (body.name ?? "").trim().slice(0, 80);
  if (!name) return json({ error: "name_required" }, { status: 400 });
  const [row] = await db.insert(playlists).values({ name }).returning();
  if (telegramConfigured()) scheduleSnapshot();
  return json({ id: row.id, name: row.name, tracks: 0, durationSec: 0, covers: [] }, { status: 201 });
}
